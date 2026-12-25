// Commands added in 0.18 after the label by label comparison. They join the command table of domain.mjs.
import { today, addDays, fail } from './db.mjs';
import { CMD, FREE, AUTO, MONTH, notify, purge, cardTwice, monthEnd } from './domain.mjs'; import { post, reverse, balances, needAcc } from './ledger.mjs';
const sumBy = (a, f) => a.reduce((x, y) => x + (Number(f(y)) || 0), 0), whole = v => /^\d[\d,]*$/.test(v) ? Number(v.replaceAll(',', '')) : NaN;

// What the insurance offices really billed for each person, pasted from their notice. It wins over the calculated premium.
const BILL = { 국민연금: ['np'], 건강보험: ['hi', 'ltc'], 고용보험: ['ei'] };
export function noticeApply(s, month, only) {
  const N = s.all('inotice', x => x.month === month && x.parts?.length && (!only || x.id === only)), by = new Map(s.all('payslip', x => x.month === month && x.status === '작성중').map(x => [x.employee, x])), hit = new Set();
  for (const r of N) for (const p of r.parts) { const x = by.get(p.e); if (!x) continue; const v = { [BILL[r.kind][0]]: p.a, ...(p.b !== undefined && BILL[r.kind][1] ? { [BILL[r.kind][1]]: p.b } : {}) }, o = { ...x, ...v }; v.deduct = o.np + o.hi + o.ltc + o.ei + o.tax + o.ltax + (o.other || 0); v.net = o.gross - v.deduct; by.set(p.e, s.upd(x.id, v)); hit.add(p.e); }
  return hit.size;
}
const makePay = CMD.payrollRun;
Object.assign(CMD, {
  stmtDup(s) { const L = cardTwice(s); if (!L.length) fail('겹친 거래가 없습니다'); for (const x of L) s.upd(x.drop.id, { note: `${x.drop.note ? x.drop.note + ' / ' : ''}체크카드와 겹침` }, '제외'); return { msg: `${L.length}건을 제외했습니다. 수집 명세에서 되돌릴 수 있습니다` }; },
  payrollRun(s, r, p, ctx) { const x = makePay(s, r, p, ctx), n = noticeApply(s, p.month); return n ? { ...x, msg: `${x.msg}. ${n}명은 공단 고지 금액을 넣었습니다` } : x; },
  noticeLines(s, r, p, ctx) {
    if (!(ctx?.user.role === 'admin' || ctx?.user.perms?.hr >= 3)) fail('급여를 볼 수 있는 사람만 할 수 있습니다', 403); if (!BILL[r.kind]) fail('산재보험은 회사가 모두 내므로 직원별 금액이 없습니다'); MONTH(r.month);
    const E = s.all('employee'), parts = [], bad = []; for (const line of String(p.text || '').split('\n').map(x => x.trim()).filter(Boolean)) {
      const m = line.match(/^(.+?)[\s,]+(\d[\d,]*)(?:[\s]+(\d[\d,]*))?$/), who = m && m[1].replace(/,$/, '').trim(), L = m ? E.filter(e => e.code === who || e.name === who) : [], live = L.filter(e => e.status !== '퇴사'), e = live.length === 1 ? live[0] : L.length === 1 ? L[0] : null, a = m && whole(m[2]), b = m?.[3] ? whole(m[3]) : undefined;
      if (!e || !Number.isFinite(a) || b !== undefined && !Number.isFinite(b)) { bad.push(line.slice(0, 30)); continue; } if (parts.some(x => x.e === e.id)) fail(`${e.name}이(가) 두 번 있습니다`); parts.push({ e: e.id, a, ...(b === undefined ? {} : { b }) });
    }
    if (bad.length) fail(`직원을 찾지 못했거나 금액이 아닌 줄이 있습니다: ${bad.slice(0, 3).join(' / ')}. 이름이 같은 직원은 사번으로 적으세요`); if (!parts.length) fail('직원별 금액을 적으세요');
    s.upd(r.id, { parts }); const open = s.all('payslip', x => x.month === r.month && x.status === '작성중').length, n = open ? noticeApply(s, r.month, r.id) : 0; return { msg: `${parts.length}명의 고지 금액을 저장했습니다. ${n ? `급여대장 ${n}명에 넣었습니다` : open ? '급여대장에 맞는 직원이 없습니다' : '급여대장을 만들 때 넣습니다'}` };
  },
  // Year-end settlement of everyone still employed on the last day of the year, filled from the confirmed payslips.
  yearendMake(s, _, p) {
    const y = String(p.year || ''); if (!/^20\d\d$/.test(y)) fail('귀속연도를 2026처럼 적으세요'); const has = new Set(s.all('yearend', x => String(x.year) === y).map(x => x.employee)), P = Object.groupBy(s.all('payslip', x => x.month.startsWith(y) && x.status !== '작성중'), x => x.employee); let n = 0, kept = 0;
    for (const [id, L] of Object.entries(P)) { const e = s.get(id); if (!e || e.left && e.left < `${y}-12-31`) continue; if (has.has(id)) { kept++; continue; } const d = AUTO.yearendCalc(s, { year: +y, employee: id, gross: sumBy(L, x => x.taxable), paid: sumBy(L, x => x.tax), dependents: e.dependents || 1, children: Math.min(e.kids || 0, Math.max(0, (e.dependents || 1) - 1)) || undefined, insurance: sumBy(L, x => x.np + x.hi + x.ltc + x.ei) }); s.ins('yearend', d, '작성중'); n++; }
    if (!n) fail(kept ? '대상 직원의 연말정산이 이미 모두 있습니다' : `${y}년에 확정한 급여대장이 없습니다`); return { msg: `${n}명의 연말정산을 만들었습니다${kept ? `. 이미 있는 ${kept}명은 그대로 두었습니다` : ''}. 카드·의료비 같은 공제는 직원이 낸 자료를 보고 넣으세요` };
  },
  // For a company that books purchases but keeps no stock ledger: what was counted at the month end decides what was used.
  // Goods and materials used leave their accounts, pass through work in progress and finished goods, and end in cost of sales.
  stockClose(s, _, p) {
    const m = MONTH(p.month), to = monthEnd(m); if (s.all('move', x => x.date.startsWith(m) && x.cost > 0 && x.status !== '취소').length) fail('이 달은 수불부가 재고와 원가를 이미 전기했습니다. 남은 수량이 다르면 재고 실사로 맞추세요');
    const old = s.all('journal', j => j.source === '기말재고' && j.date === to && j.status === '확정')[0]; if (old) reverse(s, old, to); const b = balances(s, { to }), A = Object.fromEntries(s.all('account').map(a => [a.code, a.id])), bal = c => b[A[c]]?.bal || 0, end = c => { const v = p['e' + c]; if (v === undefined || v === '' || v === null) return null; const n = Math.round(Number(v)); if (!(n >= 0)) fail('기말 재고는 0 이상의 금액으로 적으세요'); return n; };
    const E = Object.fromEntries(['146', '153', '162', '169', '150'].map(c => [c, end(c)])); if (Object.values(E).every(v => v === null)) fail('기말 재고를 하나 이상 적으세요'); const used = c => E[c] === null ? 0 : bal(c) - E[c], goods = used('146'), mat = used('153') + used('162'), made = bal('169') + mat - (E[169] ?? bal('169')), sold = E[150] === null ? made : bal('150') + made - E[150];
    const L = [['451', goods], ['146', -goods], ['153', -used('153')], ['162', -used('162')], ['169', mat - made], ['150', made - sold], ['455', sold]].filter(x => x[1]).map(([a, v]) => v > 0 ? { a, debit: v } : { a, credit: -v }); if (!L.length) fail('장부 잔액과 기말 재고가 같아서 옮길 금액이 없습니다');
    const j = post(s, { date: to, kind: '결산', note: `${m} 기말 재고로 원가 대체`, source: '기말재고', lines: L }); return { msg: `${m} 매출원가 ${(goods + sold).toLocaleString()}원을 전기했습니다${old ? '. 전에 만든 전표는 역분개했습니다' : ''}`, open: ['journal', j.id] };
  },
  holderAsk(s) {
    const L = s.all('shareholder', x => !x.eNotice && x.email); if (!L.length) fail('이메일이 있고 아직 동의하지 않은 주주가 없습니다'); const co = s.db.prepare('SELECT name FROM companies WHERE id=?').get(s.co).name; let n = 0;
    for (const x of L) if (s.db.mailOut?.(s, x.email, `[${co}] 주주총회 소집 통지를 이메일로 받는 데 동의하십니까?`, `${x.name}님께\n\n${co}입니다. 앞으로 주주총회 소집 통지를 우편 대신 이메일로 보내 드리려고 합니다.\n동의하시면 이 메일에 "동의합니다"라고 답장해 주세요. 답장이 없으면 지금처럼 우편으로 보내 드립니다.\n\n${co}`)) { n++; s.upd(x.id, { asked: today() }); }
    if (!n) fail('메일 발송 서버가 연결되지 않았습니다. 시스템 › 메일 발송 서버에서 먼저 연결하세요'); return { msg: `${n}명에게 보냈습니다. 답장을 받으면 주주 정보에서 전자 통지 동의에 표시하세요` };
  },
  // A paper that turns up while others are still deciding. What was attached first stays; the drafter is told.
  docAttach(s, _, p, ctx) {
    if (!s.policy('approval', 'addFile')) fail('결재 중인 문서에 첨부를 더하지 않는 회사입니다'); const r = s.need(p.id, 'doc'); if (r.status !== '진행중') fail('진행 중인 문서에만 더할 수 있습니다'); const f = s.db.prepare('SELECT id,name FROM files WHERE id=? AND company=?').get(String(p.file || '').split('|')[0], s.co) || fail('첨부 파일을 찾을 수 없습니다'); if ((r.more || []).length >= 10) fail('첨부는 10개까지 더할 수 있습니다');
    s.upd(r.id, { more: [...(r.more || []), { file: `${f.id}|${f.name}`, by: ctx.user.name, at: today() }] }); if (r.drafter !== ctx.emp) notify(s, r.drafter, `${ctx.user.name}님이 첨부를 더했습니다: ${r.name}`, 'approval'); return { msg: `${r.no}에 첨부를 더했습니다` };
  },
});
Object.assign(FREE, { stockClose: ['accounting', 2], stmtDup: ['accounting', 2], yearendMake: ['hr', 3], holderAsk: ['ga', 3], docAttach: ['approval', 3] });

export function dailyMore(s) {
  const n = s.policy('sales', 'spotKeep'); if (n) purge(s, '방문 위치', s.all('activity', r => r.spot && r.date <= addDays(today(), -n)), { spot: undefined }, '방문 위치 확인 기록', `방문 뒤 ${n}일`);
}
