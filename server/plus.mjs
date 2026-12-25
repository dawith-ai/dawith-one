// Commands added in 0.18: tax adjustments, bad debts, client work, consolidation. They join the command table of domain.mjs.
import { today, addDays, addMonths, dayDiff, fail } from './db.mjs'; import { nextOpen } from '../shared/holiday.mjs';
import { post, reverse, acc, won, balances, partnerBal, addMove, stock, INV, needAcc } from './ledger.mjs';
import { CMD, FREE, AUTO, MONTH, monthEnd, notify, roleNotify, newTrade, fxRate, dayOff, fy, fyOf } from './domain.mjs';
import { R, vatAdj } from './reports.mjs';
const sumBy = (a, f) => a.reduce((x, y) => x + (Number(f(y)) || 0), 0), num = v => String(v || '').replace(/\D/g, '');
// Accounts that companies made before 0.18 do not have yet.
export { needAcc };
const back = (s, src, id, date) => { const L = s.all('journal', j => j.source === src && j.srcId === id && j.status === '확정'); for (const j of L) reverse(s, j, date || today()); return L.length; };
export const TAXBACK = 10 / 110, LIFE = { 건물: 40, 차량운반구: 5, 기계장치: 8, 비품: 5, 소프트웨어: 5 };
// The day a monthly cost is paid when its own day falls on a day off.
export const payDate = (s, f, ym) => { const last = +monthEnd(ym).slice(8); let d = `${ym}-${String(Math.min(f.day || 25, last)).padStart(2, '0')}`; const step = f.rest === '앞 영업일' ? -1 : f.rest === '다음 영업일' ? 1 : 0; if (step) for (let i = 0; i < 15 && dayOff(s, d); i++) d = addDays(d, step); return d; };

const YQ = p => { const year = String(p?.year ?? ''), quarter = String(p?.quarter ?? ''); if (!/^20\d\d$/.test(year) || !/^[1-4]$/.test(quarter)) fail('연도와 분기를 고르세요'); return { year, quarter }; };

Object.assign(AUTO, {
  vatAdjFill(s, d) { if (d.amount) return d; const [a, b] = s.policy('accounting', 'agriRate').split('/').map(Number), v = d.kind === '대손세액' ? d.base * TAXBACK : d.kind === '의제매입세액' ? d.base * a / b : d.rate ? d.base * d.rate / 100 : 0; if (!(v > 0)) fail('세액을 적거나, 기준금액과 요율을 적으세요'); return { ...d, amount: Math.floor(v) }; },
  corpCheck(s, d, id) { for (let p = d.parent, n = 0; p; p = s.get(p)?.parent) if (p === id || ++n > 20) fail('상위 회사를 자기 자신이나 아래 회사로 정할 수 없습니다'); return d; },
});

Object.assign(CMD, {
  // ── VAT ──
  vatAdjMake(s, _, p) {
    const { year: y, quarter: q } = YQ(p), { from, to } = R.vat(s, { year: y, quarter: q }).span, T = s.all('trade', t => t.status === '전기됨' && t.date >= from && t.date <= to), sup = f => sumBy(T.filter(f), t => t.supply); let n = 0;
    for (const a of s.all('vatadj', a => a.auto && String(a.year) === y && a.quarter === q)) s.del(a.id); const put = (kind, name, base, amount) => { if (amount > 0) { s.ins('vatadj', { year: +y, quarter: q, kind, name, base, amount, auto: true }); n++; } };
    const agri = sup(t => t.side === '매입' && t.vatType === '면세' && t.agri), [a, b] = s.policy('accounting', 'agriRate').split('/').map(Number); put('의제매입세액', `면세 농산물 매입 ${a}/${b}`, agri, Math.floor(agri * a / b));
    const common = T.filter(t => t.side === '매입' && t.common && ['과세', '카드과세', '현금영수증'].includes(t.vatType)), tax = sumBy(common, t => t.tax), free = sup(t => t.side === '매출' && t.vatType === '면세'), all = sup(t => t.side === '매출'), rate = all > 0 ? free / all : 0;
    if (tax >= 50000 && rate > 0 && !(rate < .05 && tax < 5e6)) put('공통매입 불공제', `면세 비율 ${(rate * 100).toFixed(2)}%`, tax, Math.floor(tax * rate)); return { msg: n ? `조정 ${n}건을 계산했습니다` : '이 분기에 계산할 조정이 없습니다' };
  },
  vatSettle(s, _, p) {
    p = YQ(p); const r = R.vat(s, { year: p.year, quarter: p.quarter }), v = r.calc, A = vatAdj(s, p.year, p.quarter), note = `부가세 정리 ${p.year}년 ${p.quarter}분기`; if (s.all('journal', j => j.source === '부가세 정리' && j.note === note && j.status !== '역분개됨').length) fail('이 분기 정리 전표가 이미 있습니다. 다시 만들려면 먼저 역분개하세요');
    const side = (a, x) => x >= 0 ? { a, debit: x } : { a, credit: -x }, C = { 대손세액: '835', 의제매입세액: '455', 가산세: '817', '그 밖의 가산': '817', '공통매입 불공제': '831' }, L = [side('255', v.out), side('135', -v.inn)]; let net = v.pay;
    for (const x of A.rows.filter(x => x.kind !== '예정고지세액')) { if (x.kind === '대손세액') needAcc(s, '835', '대손상각비', '판매관리비'); L.push(side(C[x.kind] || '930', x.sign * x.amount)); net += x.sign * x.amount; }
    L.push(net >= 0 ? { a: '253', credit: net, memo: '부가세' } : { a: '120', debit: -net, memo: '부가세 환급' }); if (!L.some(l => l.debit || l.credit)) fail('정리할 세액이 없습니다');
    if (A.rows.some(x => x.kind === '예정고지세액')) s.warn('예정고지로 이미 낸 세금은 전표에서 뺐습니다. 낼 때 적은 계정에서 따로 정리하세요'); post(s, { date: r.span.to, kind: '결산', note, source: '부가세 정리', lines: L }); return { msg: `부가세 ${Math.abs(net).toLocaleString()}원을 ${net >= 0 ? '미지급금' : '미수금'}으로 옮겼습니다` };
  },
  badDebt(s, t, p) {
    const left = t.total - (t.paid || 0); if (t.side !== '매출' || t.pay !== '외상' || !(left > 0)) fail('받을 돈이 남은 외상 매출만 대손으로 처리합니다'); needAcc(s, '835', '대손상각비', '판매관리비'); const date = p.date || today();
    post(s, { date, note: `대손 ${s.get(t.partner)?.name || ''} ${t.no}`, source: '대손', srcId: t.id, lines: [{ a: '835', debit: left, partner: t.partner }, { a: '108', credit: left, partner: t.partner }] }); s.upd(t.id, { paid: t.total, written: left });
    const on = p.reason !== '그 밖의 사유' && ['과세', '카드과세', '현금영수증'].includes(t.vatType); if (on) s.ins('vatadj', { year: +date.slice(0, 4), quarter: String(Math.ceil(+date.slice(5, 7) / 3)), kind: '대손세액', name: `${s.get(t.partner)?.name || ''} ${t.no} ${p.reason}`, base: left, amount: Math.floor(left * TAXBACK), src: t.id }); return { msg: `${left.toLocaleString()}원을 대손으로 처리했습니다${on ? '. 부가세 조정에 대손세액을 넣었습니다' : ''}` };
  },
  badDebtBack(s, t, p) { if (!t.written) fail('대손으로 처리한 매출이 아닙니다'); back(s, '대손', t.id, p.date); for (const a of s.all('vatadj', a => a.src === t.id)) s.del(a.id); s.upd(t.id, { paid: t.paid - t.written || undefined, written: undefined }); return { msg: '대손을 되돌렸습니다. 다시 받을 돈으로 잡힙니다' }; },
  // The return is kept as it was filed, so a later change in the books can be seen.
  vatFile(s, _, p) { p = YQ(p); const r = R.vat(s, { year: p.year, quarter: p.quarter }), a = CMD.taxfileMake(s, null, { name: `부가세 ${p.year}년 ${p.quarter}분기`, kind: '부가세', period: { 1: `${p.year}-1기예정`, 2: `${p.year}-1기`, 3: `${p.year}-2기예정`, 4: `${p.year}-2기` }[p.quarter], due: r.due, amount: Math.max(0, r.final) }); s.upd(a.open[1], { snap: r.tables[0].rows.map(({ name, supply, tax }) => ({ name, supply, tax })) }); return a; },
  dividePost(s, r) {
    const cash = r.cash || 0, legal = r.legal || 0, free = r.free || 0, stockDiv = r.stock || 0, t = cash + legal + free + stockDiv; if (!(t > 0)) fail('처분할 금액을 적으세요'); const have = -(balances(s, { to: r.date })[acc(s, '375')]?.bal || 0); if (t > have) fail(`이월이익잉여금 ${have.toLocaleString()}원보다 많이 처분할 수 없습니다. 손익 마감을 먼저 했는지 확인하세요`);
    const cap = -(balances(s, { to: r.date })[acc(s, '331')]?.bal || 0), kept = -(balances(s, { to: r.date })[needAcc(s, '351', '이익준비금', '자본')]?.bal || 0); if (cash && legal < Math.min(Math.ceil(cash / 10), Math.max(0, Math.floor(cap / 2) - kept))) s.warn('이익준비금은 자본금의 절반이 될 때까지 현금배당의 10분의 1 이상을 쌓아야 합니다');
    needAcc(s, '356', '임의적립금', '자본'); needAcc(s, '261', '미지급배당금', '유동부채'); post(s, { date: r.date, note: `이익잉여금 처분 ${r.year}`, source: `처분 ${r.year}`, srcId: r.id, lines: [{ a: '375', debit: t }, { a: '261', credit: cash }, { a: '351', credit: legal }, { a: '356', credit: free }, { a: '331', credit: stockDiv }] }); s.upd(r.id, {}, '전기됨'); return { msg: '처분 전표를 만들었습니다' };
  },
  // ── ledger helpers ──
  journalBulk(s, _, p, ctx) { let n = 0; for (const i of p.items || []) { const j = s.need(i.item, 'journal'); if (j.status !== '임시') continue; CMD.journalConfirm(s, j, {}, ctx); n++; } if (!n) fail('확정할 임시 전표가 없습니다'); return { msg: `${n}건을 확정했습니다` }; },
  ruleFromStmt(s, _, p) { let n = 0; for (const i of p.items || []) { const r = s.need(i.item, 'stmt'), keyword = stmtWord(r.name); if (!keyword || !r.account || s.all('rule').some(k => k.keyword === keyword)) continue; s.ins('rule', { keyword, name: keyword, side: r.in ? '입금' : '출금', account: r.account, partner: r.partner }); n++; } if (!n) fail('만들 규칙이 없습니다'); return { msg: `규칙 ${n}개를 만들었습니다. 자동으로 확정하려면 규칙에서 켜세요` }; },
  fxLoad(s) {
    const on = today(), H = new Set(s.all('fxitem', x => x.status === '미평가').map(x => x.name)); let n = 0; const put = (name, kind, currency, amount, bookRate) => { if (!(amount > 0) || H.has(name) || !bookRate) return; s.ins('fxitem', { name, kind, currency, amount: +amount.toFixed(2), bookRate, closeRate: fxRate(s, currency, on) }, '미평가'); n++; };
    for (const a of s.all('bankacct', a => a.currency && a.currency !== 'KRW')) put(a.name, '외화자산', a.currency, (a.opening || 0) + sumBy(s.all('stmt', x => x.bank === a.id && x.status !== '제외'), x => (x.in || 0) - (x.out || 0)), fxRate(s, a.currency, addDays(on.slice(0, 8) + '01', -1)) || fxRate(s, a.currency));
    const ap = partnerBal(s, '251'); for (const [k, v] of Object.entries(ap)) { const o = v < 0 && s.all('po', o => o.partner === k && o.currency && o.currency !== 'KRW' && o.rate).at(-1); if (o) put(`${s.get(k)?.name} 외상매입금`, '외화부채', o.currency, -v / o.rate, o.rate); }
    const ar = partnerBal(s, '108'); for (const [k, v] of Object.entries(ar)) { const o = v > 0 && s.all('order', o => o.partner === k && o.currency && o.currency !== 'KRW' && o.rate).at(-1); if (o) put(`${s.get(k)?.name} 외상매출금`, '외화자산', o.currency, v / o.rate, o.rate); } if (!n) fail('새로 가져올 외화 잔액이 없습니다'); return { msg: `외화 잔액 ${n}건을 가져왔습니다. 금액을 확인한 뒤 평가하세요` };
  },
  noteDefaults(s) {
    const H = new Set(s.all('fsnote').map(x => x.name)), F = fy(s, today().slice(0, 4)), b = balances(s, { to: today() }), v = (...c) => won(sumBy(c, k => b[s.all('account').find(a => a.code === k)?.id]?.bal)).toLocaleString() + '원', co = s.db.prepare('SELECT name,info FROM companies WHERE id=?').get(s.co), info = JSON.parse(co.info || '{}'), kinds = s.all('asset', a => !['처분', '폐기'].includes(a.status));
    const L = [['회사의 개요', `${co.name}은(는) ${info.address || '(본점 주소)'}에 본점을 두고 (사업 내용)을 하고 있습니다. 대표자는 ${info.ceo || '(대표자)'}입니다.`], ['재무제표 작성 기준', `이 재무제표는 ${s.policy('accounting', 'gaap')}에 따라 작성했습니다. 회계기간은 ${F.from}부터 ${F.to}까지입니다.`], ['중요한 회계정책', `재고자산은 ${s.policy('logistics', 'valuation')}으로 평가하고, 장부수량은 ${s.policy('logistics', 'stockMethod')}으로 관리합니다. 유형자산은 자산마다 정한 정액법이나 정률법으로 상각합니다.`], ['현금과 예금', `현금 ${v('101')}, 보통예금 ${v('103')}입니다. 사용이 제한된 예금: (없음 또는 내용)`], ['매출채권', `외상매출금 ${v('108')}, 받을어음 ${v('110')}입니다.`], ['재고자산', `상품 ${v('146')}, 제품 ${v('150')}, 원재료 ${v('153')}, 부재료 ${v('162')}, 재공품 ${v('169')}입니다.`], ['유형자산', `자산 ${kinds.length}건, 취득가액 ${won(sumBy(kinds, a => a.cost)).toLocaleString()}원, 감가상각누계액 ${won(sumBy(kinds, a => a.accum)).toLocaleString()}원입니다.`], ['차입금', '차입처, 이자율, 만기, 금액: (표로 적으세요)'], ['퇴직급여충당부채', `임직원이 한꺼번에 퇴직할 때 줄 금액을 기준으로 쌓습니다. 장부 금액은 ${(-(b[acc(s, '295')]?.bal || 0)).toLocaleString()}원입니다.`], ['우발부채와 약정', '진행 중인 소송, 지급보증, 담보로 제공한 자산: (없음 또는 내용)'], ['특수관계자와의 거래', '특수관계자, 거래 내용, 채권과 채무 잔액: (없음 또는 내용)'], ['보고기간 뒤 사건', '(없음 또는 내용)']].filter(x => !H.has(x[0]));
    L.forEach(([name, body], i) => s.ins('fsnote', { order: s.all('fsnote').length + 1, name, body })); return { msg: L.length ? `주석 ${L.length}개를 만들었습니다. 괄호 안은 회사에 맞게 고치세요` : '기본 주석이 모두 있습니다' };
  },
  // ── work for client companies ──
  clientJobs(s, _, p) {
    const m = MONTH(p?.month || today().slice(0, 7)), y = +m.slice(0, 4), mm = m.slice(5), day = d => nextOpen(`${m}-${d}`), H = new Set(s.all('clientjob').map(j => j.client + j.kind + j.period)); let n = 0; const prev = addMonths(m + '-01', -1).slice(0, 7);
    const DUE = { 법인: [['원천세', prev, day('10')], ...({ '01': [['부가세', `${y - 1}-2기`, day('25')]], '04': [['부가세', `${y}-1기예정`, day('25')]], '07': [['부가세', `${y}-1기`, day('25')]], 10: [['부가세', `${y}-2기예정`, day('25')]], '03': [['법인세', `${y - 1}`, day('31')]] }[mm] || [])], 일반과세: [['원천세', prev, day('10')], ...({ '01': [['부가세', `${y - 1}-2기`, day('25')]], '07': [['부가세', `${y}-1기`, day('25')]], '05': [['종합소득세', `${y - 1}`, day('31')]] }[mm] || [])], 간이과세: { '01': [['부가세', `${y - 1}`, day('25')]], '05': [['종합소득세', `${y - 1}`, day('31')]] }[mm] || [], 면세: { '02': [['사업장 현황신고', `${y - 1}`, day('10')]], '05': [['종합소득세', `${y - 1}`, day('31')]] }[mm] || [] };
    for (const c of s.all('client', c => c.status === '수임')) for (const [kind, period, due] of [['장부 마감', prev, day('08')], ...DUE[c.kind || '법인']]) if (!H.has(c.id + kind + period)) { s.ins('clientjob', { client: c.id, kind, period, due, owner: c.manager, name: `${c.name} ${kind} ${period}` }, '대기'); n++; } return { msg: n ? `${m} 할 일 ${n}건을 만들었습니다` : '이 달 할 일이 이미 있습니다' };
  },
  clientBill(s, _, p) {
    const m = MONTH(p.month), today1 = today(); let n = 0, t = 0; const account = needAcc(s, '412', '용역매출', '매출');
    for (const c of s.all('client', c => c.status === '수임' && c.fee > 0 && !(c.billed || []).includes(m))) { const P = s.all('partner').find(x => num(c.bizno) && num(x.bizno) === num(c.bizno) || x.name === c.name) || s.ins('partner', { code: s.seq('C'), name: c.name, bizno: c.bizno, kind: '매출처' }, '사용'), d = `${m}-${String(Math.min(c.billDay || 25, +monthEnd(m).slice(8))).padStart(2, '0')}`; newTrade(s, { date: d > today1 ? today1 : d, side: '매출', vatType: '과세', partner: P.id, name: `기장료 ${m}`, supply: c.fee, tax: Math.floor(c.fee / 10), account, pay: '외상', eTax: '전자', source: '기장료' }); s.upd(c.id, { billed: [...(c.billed || []), m].slice(-60) }); n++; t += c.fee; }
    if (!n) fail('이 달에 새로 청구할 수임처가 없습니다'); return { msg: `${n}곳에 기장료 ${t.toLocaleString()}원을 청구했습니다` };
  },
  consolFix(s, _, p) { if (!/^20\d\d$/.test(String(p.year ?? ''))) fail('연도를 고르세요'); if (s.policy('accounting', 'consolClose') && !s.all('journal', j => j.source === '손익마감' && fyOf(s, j.date) === String(p.year)).length) fail(`${p.year}년 손익 마감을 먼저 하세요`); const r = R.consol(s, { year: p.year }); s.ins('consolfix', { year: String(p.year), date: today(), by: s.user.name, vals: Object.fromEntries(r.kpis.map(k => [k.label, k.value])) }); return { msg: `${p.year}년 연결 금액을 확정본으로 남겼습니다` }; },
});
export const stmtWord = name => (String(name).match(/[^\d\s*()\-_/.:,]{2,}/g) || []).sort((a, b) => b.length - a.length)[0];
Object.assign(FREE, { vatAdjMake: ['accounting', 2], vatSettle: ['accounting', 3], vatFile: ['accounting', 2], journalBulk: ['accounting', 2], ruleFromStmt: ['accounting', 2], fxLoad: ['accounting', 2], noteDefaults: ['accounting', 2], clientJobs: ['accounting', 2], clientBill: ['accounting', 3], consolFix: ['accounting', 3] });

// Once a day, next to policyJobs.
export function dailyPlus(s) {
  const t = today(), quiet = f => { try { return f(); } catch { return null; } }, all = s.policy('accounting', 'fixedDraft') ? '임시 전표' : '';
  for (const f of s.all('fixedcost', f => f.status === '사용' && (!f.end || f.end >= t))) { const how = f.how || all; if (!how) continue; for (const ym of [t.slice(0, 7), addMonths(t.slice(0, 8) + '01', 1).slice(0, 7)]) { const d = payDate(s, f, ym); if (d > t || (f.lastMade || '') >= ym) continue; quiet(() => {
    if (how === '임시 전표' && f.account) post(s, { date: d < t.slice(0, 8) + '01' ? t : d, note: `고정비 ${f.name}`, source: '고정비', srcId: f.id, status: '임시', lines: [{ account: f.account, debit: f.amount, partner: f.partner }, { a: '253', credit: f.amount, partner: f.partner }] });
    else if (how === '이체 만들기' && f.account) { const P = s.get(f.partner); s.ins('transfer', { date: d, name: f.name, partner: f.partner, account: f.account, amount: f.amount, bank: f.bank, toBank: P?.payBank, toNumber: P?.payNo, toHolder: P?.payHolder, fixed: f.id }, '대기'); }
    else if (how === '지출결의 초안' && f.owner && s.get(f.owner)?.status === '재직' && s.all('form', x => x.effect === '결의서 생성' && x.status !== '중지').length) { const P = s.get(f.partner); CMD.docSubmit(s, null, { draft: true, form: s.all('form', x => x.effect === '결의서 생성' && x.status !== '중지')[0].id, name: `${f.name} ${ym}`, amount: f.amount, account: f.account, partner: f.partner, body: `지급 예정일 ${d}`, payAccount: P?.payNo ? [P.payBank, P.payNo].filter(Boolean).join(' ') : undefined, payHolder: P?.payHolder }, { emp: f.owner }); notify(s, f.owner, `고정비 지출결의 초안을 만들었습니다. 확인하고 올리세요: ${f.name}`, 'approval/p:approval?box=draft'); }
    else { const text = `오늘 낼 고정비: ${f.name} ${f.amount.toLocaleString()}원`; f.owner ? notify(s, f.owner, text, 'accounting/e:fixedcost') : roleNotify(s, 'accounting', text, 'accounting/e:fixedcost'); }
    s.upd(f.id, { lastMade: ym }); }); } }
  const missed = s.all('transfer', x => ['대기', '승인'].includes(x.status) && x.date === addDays(t, -1)); if (missed.length) roleNotify(s, 'accounting', `어제까지 보낼 이체 ${missed.length}건이 남아 있습니다`, 'accounting/e:transfer');
  for (const j of s.all('clientjob', j => j.status !== '완료' && j.owner && (j.due === t || j.due === addDays(t, 3)))) notify(s, j.owner, `${j.due === t ? '오늘' : j.due} 기한: ${j.name}`, 'accounting/r:clientFee?tab=할 일');
}
