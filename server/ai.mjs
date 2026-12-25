import { today, addDays } from './db.mjs';
import { stock, partnerBal, balances, acc } from './ledger.mjs';
import { plSum } from './reports.mjs';
// Rule-based Korean command parser. It never writes: it answers from data or returns a draft
// that the user must approve, and approval goes through the normal permission checks.
const w = n => Math.round(n).toLocaleString('ko-KR') + '원';
export function parseDate(t) {
  const d = today(); let m;
  if (/모레/.test(t)) return addDays(d, 2); if (/내일/.test(t)) return addDays(d, 1);
  if ((m = t.match(/(\d{4})-(\d\d?)-(\d\d?)/))) return `${m[1]}-${m[2].padStart(2, 0)}-${m[3].padStart(2, 0)}`;
  if ((m = t.match(/(\d\d?)월\s*(\d\d?)일/))) { const x = `${d.slice(0, 4)}-${m[1].padStart(2, 0)}-${m[2].padStart(2, 0)}`; return x < d ? `${+d.slice(0, 4) + 1}${x.slice(4)}` : x; }
  if ((m = t.match(/(다음\s*주\s*)?([월화수목금토일])요일/))) { const want = '일월화수목금토'.indexOf(m[2]), cur = new Date(d).getUTCDay(); let n = (want - cur + 7) % 7; if (m[1]) n = (want || 7) - (cur || 7) + 7; return addDays(d, n); }
  return d;
}
export function parseTime(t) { const m = t.match(/(오전|오후)?\s*(\d\d?)시\s*(반|(\d\d?)분)?/) || []; if (!m[2]) return null; let h = +m[2]; if (m[1] === '오후' && h < 12) h += 12; if (!m[1] && h >= 1 && h <= 7) h += 12; return `${String(h).padStart(2, 0)}:${m[3] === '반' ? '30' : (m[4] || '0').padStart(2, '0')}`; }
export function parseWon(t) { const s = t.replaceAll(',', ''); let v = 0, hit = false; for (const [re, u] of [[/(\d+(?:\.\d+)?)\s*억/, 1e8], [/(\d+(?:\.\d+)?)\s*천만/, 1e7], [/(\d+(?:\.\d+)?)\s*백만/, 1e6], [/(\d+(?:\.\d+)?)\s*만/, 1e4]]) { const m = s.match(re); if (m) { v += +m[1] * u; hit = true; } } if (hit) return Math.round(v); const m = s.match(/(\d{3,})\s*원/); return m ? +m[1] : 0; }
export function think(s, text, ctx, can) {
  const t = text.trim(), has = (...k) => k.some(x => t.includes(x)), date = parseDate(t), deny = m => ({ text: `${m} 정보를 볼 권한이 없습니다.` });
  const name = (type, min = 2) => s.all(type).filter(x => x.name?.length >= min && t.includes(x.name.replace(/\(주\)|㈜/g, '').trim())).sort((a, b) => b.name.length - a.name.length)[0];
  if (has('예약') && has('회의실', '차량')) { const from = parseTime(t) || '10:00', to = `${String(Math.min(23, +from.slice(0, 2) + 1)).padStart(2, 0)}:${from.slice(3)}`, r = [...new Set(s.all('reservation').map(r => r.resource))].find(r => t.includes(r)) || (has('차량') ? s.all('vehicle')[0]?.name || '업무차량' : '대회의실'); return { text: '이렇게 예약할까요?', draft: { label: '자원 예약', entity: 'reservation', data: { kind: has('차량') ? '차량' : '회의실', resource: r, date, from, to, employee: ctx.emp, name: '회의' } } }; }
  if (has('휴가', '연차', '반차')) { if (has('며칠', '남', '잔여', '몇')) return { text: '잔여 연차는 내 연차 화면에서 확인하세요.', go: 'portal/r:myLeave' }; return { text: '휴가 신청서를 준비했습니다. 결재선을 확인하고 상신하세요.', go: `approval/p:draft?form=휴가신청서&from=${date}&to=${date}&leaveKind=${has('오전') ? '오전반차' : has('반차') ? '오후반차' : '연차'}` }; }
  if (has('재고')) { if (!can('item')) return deny('재고'); const i = name('item'); if (i) { const x = stock(s)[i.id]; return { text: `${i.name}의 현재고는 ${(x?.qty || 0).toLocaleString()}${i.unit || ''}입니다. 재고금액 ${w(x?.value || 0)}, 안전재고 ${i.safety || 0}.`, go: 'logistics/r:moveReport?item=' + i.id }; } return { text: '품목별 재고 화면을 열어 보세요.', go: 'logistics/r:stock' }; }
  if (has('미수', '외상')) { if (!can('journal')) return deny('채권'); const b = partnerBal(s, '108'), p = name('partner'); if (p) return { text: `${p.name}의 미수금은 ${w(b[p.id] || 0)}입니다.`, go: 'accounting/r:partnerLedger?partner=' + p.id }; const top = Object.entries(b).sort((a, c) => c[1] - a[1]).slice(0, 3).map(([k, v]) => `${s.get(k)?.name} ${w(v)}`).join(', '); return { text: `전체 미수금은 ${w(Object.values(b).reduce((a, c) => a + c, 0))}입니다. 많은 순서: ${top}`, go: 'accounting/r:aging' }; }
  if (has('매출', '이익', '손익') && !has('등록', '입력')) { if (!can('journal')) return deny('손익'); const m = has('지난달', '전월') ? addDays(today().slice(0, 8) + '01', -1).slice(0, 7) : today().slice(0, 7), L = plSum(s, m + '-01', m + '-31'); return { text: `${m} 매출은 ${w(L.sales)}, 매출총이익 ${w(L.gross)}, 영업이익 ${w(L.op)}입니다.`, go: 'accounting/r:is' }; }
  if (has('잔액', '현금', '예금', '통장')) { if (!can('journal')) return deny('자금'); const b = balances(s); return { text: `장부 기준 현금 ${w(b[acc(s, '101')]?.bal || 0)}, 예금 ${w(b[acc(s, '103')]?.bal || 0)}입니다.`, go: 'accounting/r:cashDaily' }; }
  if (has('전표', '비용', '결제했', '샀', '지출') && parseWon(t)) { const amt = parseWon(t), a = [['식대|회식|간식|커피|점심', '811'], ['택시|교통|주차|KTX|출장', '812'], ['접대', '813'], ['소모품|문구|용지', '830'], ['주유|차량', '822'], ['광고|홍보', '833'], ['수수료', '831'], ['임차|월세', '819'], ['통신|전화|인터넷', '814']].find(([k]) => new RegExp(k).test(t))?.[1] || '830'; return { text: `${s.all('account').find(x => x.code === a)?.name}(으)로 임시 전표를 만들까요? 확정은 미결전표함에서 합니다.`, draft: { label: `임시 전표 ${w(amt)}`, entity: 'journal', data: { date, kind: '일반', note: t.slice(0, 100), lines: [{ account: acc(s, a), debit: amt }, { account: acc(s, has('현금') ? '101' : has('카드') ? '253' : '103'), credit: amt }] } } }; }
  if (has('업무', '할 일', '할일', '해줘', '챙겨')) { const who = s.all('employee').find(e => t.includes(e.name)); return { text: '업무로 등록할까요?', draft: { label: '업무', entity: 'task', data: { name: t.replace(/(업무|할 ?일)(로|에|을|를)?\s*(추가|등록|만들어)?\s*(해줘|줘)?/g, '').trim() || t, assignee: who?.id || ctx.emp, reporter: ctx.emp, due: date, priority: has('긴급', '급') ? '긴급' : '보통' } } }; }
  if (has('일정', '약속', '미팅')) return { text: '내 일정에 넣을까요?', draft: { label: '일정', entity: 'schedule', data: { name: t.slice(0, 80), date, from: parseTime(t) || undefined } } };
  return { text: '이해하지 못했습니다. 예: "내일 오후 3시 대회의실 예약", "이번 달 매출 알려줘", "소모품 3만원 카드 결제했어", "금요일까지 견적서 정리 업무 추가".' };
}
