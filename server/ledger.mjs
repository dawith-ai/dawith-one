import { fail, today, addDays } from './db.mjs';
export const INV = { 상품: '146', 제품: '150', 원재료: '153', 부재료: '162' };
export const REV = { 상품: '401', 제품: '404' }, COGS = { 상품: '451', 제품: '455' };
export const won = n => Math.round(n || 0);

export const acc = (s, code) => s.rows('account').find(a => a.code === String(code))?.id || fail(`계정과목 ${code}이(가) 없습니다`);
// Accounts that companies made before 0.18 do not have yet.
export const needAcc = (s, code, name, group) => s.all('account').find(a => a.code === code)?.id || s.ins('account', { code, name, group }).id;
export const isClosed = (s, date) => s.all('period').some(p => p.month === date.slice(0, 7) && p.closed);
export const openPeriod = (s, date) => { if (!/^\d{4}-\d\d-\d\d$/.test(date || '') || isNaN(Date.parse(date))) fail('일자가 올바르지 않습니다'); const from = s.policy('accounting', 'postFrom'); if (from && date < from) fail(`전기 개시일(${from})보다 앞선 날짜에는 기록할 수 없습니다`); if (isClosed(s, date)) fail(`${date.slice(0, 7)}은(는) 마감된 달입니다. 마감을 풀어야 기록할 수 있습니다`); };

export function checkLines(s, lines) {
  const L = (lines || []).map(l => ({ ...l, account: l.account || (l.a && acc(s, l.a)), a: undefined, debit: won(l.debit), credit: won(l.credit) })).filter(l => l.debit || l.credit);
  if (L.length < 2) fail('전표에는 두 줄 이상이 필요합니다');
  for (const l of L) { if (l.debit < 0 || l.credit < 0 || (l.debit && l.credit)) fail('한 줄에는 차변이나 대변 하나만 0보다 크게 적습니다'); if (!s.get(l.account, 'account')) fail('계정과목을 고르세요'); }
  const d = L.reduce((x, l) => x + l.debit, 0), c = L.reduce((x, l) => x + l.credit, 0);
  if (d !== c) fail(`차변 ${d.toLocaleString()}원과 대변 ${c.toLocaleString()}원이 다릅니다`);
  return L;
}
export function post(s, { date = today(), kind = '자동', note, source, srcId, lines, status = '확정', shut }) {
  if (!shut) openPeriod(s, date); // the entry that closes a year may go into a month already closed
  return s.ins('journal', { no: s.seq('JV', date), date, kind, note, source, srcId, lines: checkLines(s, lines) }, status);
}
export function reverse(s, j, date = today()) {
  if (j.status !== '확정') fail('확정된 전표만 역분개할 수 있습니다');
  const r = post(s, { date, kind: '역분개', note: `역분개: ${j.no} ${j.note || ''}`, source: j.no, srcId: j.id, lines: j.lines.map(l => ({ ...l, debit: l.credit, credit: l.debit })) });
  s.upd(j.id, { reversedBy: r.id }, '역분개됨'); return r;
}

// ── stock: every movement stores its own cost, so inventory value always equals the sum of movements ──
export const sign = m => m.kind === '입고' ? 1 : m.kind === '출고' ? -1 : m.kind === '조정' ? Math.sign(m.qty) : 0;
export function stock(s, until) {
  const st = {};
  for (const m of s.all('move')) {
    if (until && m.date > until) continue;
    const x = st[m.item] ??= { qty: 0, value: 0, wh: {} }, sg = sign(m), q = Math.abs(m.qty);
    x.qty += sg * q; x.value += sg * (m.cost || 0) + (m.adj || 0);
    if (m.kind === '이동') { x.wh[m.warehouse] = (x.wh[m.warehouse] || 0) - q; x.wh[m.toWarehouse] = (x.wh[m.toWarehouse] || 0) + q; } else x.wh[m.warehouse] = (x.wh[m.warehouse] || 0) + sg * q;
  }
  return st;
}
// counter: contra account code. Pass null when the caller posts its own combined journal.
export function addMove(s, o, counter) {
  openPeriod(s, o.date);
  const item = s.get(o.item, 'item') || fail('품목을 고르세요'), qty = Number(o.qty);
  if (!s.get(o.warehouse, 'warehouse')) fail('창고를 고르세요');
  if (!Number.isFinite(qty) || !qty || (qty < 0 && o.kind !== '조정')) fail('수량은 0보다 커야 합니다');
  if (o.kind === '이동' && (!s.get(o.toWarehouse, 'warehouse') || o.toWarehouse === o.warehouse)) fail('받는 창고를 다르게 고르세요');
  if (o.date > addDays(today(), s.policy('logistics', 'futureDays'))) fail(`물류 전표 일자는 오늘부터 ${s.policy('logistics', 'futureDays')}일 뒤까지만 적을 수 있습니다`);
  if (o.kind === '조정' && s.user.role && s.user.role !== 'admin' && !((s.user.perms?.logistics || 0) >= 3) && s.policy('logistics', 'adminAdjust')) fail('재고 조정은 물류 관리자만 할 수 있습니다', 403);
  if (s.all('corp', c => c.kind === '지점').length) { const of = id => s.get(id)?.corp || '', a = of(o.warehouse), t = o.kind === '이동' ? of(o.toWarehouse) : o.corp ?? s.corp ?? a; if ((t || '') !== a) { const m = '창고의 사업자와 전표의 사업자가 다릅니다'; s.policy('logistics', 'siteMismatch') === '막기' ? fail(m) : s.warn(m); } }
  const cur = stock(s)[o.item] || { qty: 0, value: 0, wh: {} }, sg = sign(o), q = Math.abs(qty), out = o.kind === '출고' || o.kind === '이동' || sg < 0;
  if (out && (cur.wh[o.warehouse] || 0) < q && !s.policy('logistics', 'negativeStock')) fail(`${item.name} 재고가 모자랍니다 (현재 ${cur.wh[o.warehouse] || 0}, 필요 ${q}). 들어온 물건은 구매 › 발주에서 입고하고, 쓰기 전부터 있던 재고는 시작 안내의 지금 잔액 넣기에서 넣으세요`);
  const avg = cur.qty > 0 ? cur.value / cur.qty : item.inPrice || 0;
  const cost = o.kind === '이동' ? 0 : sg > 0 ? won(o.cost ?? q * (o.price ?? (o.kind === '조정' ? avg : item.inPrice || 0))) : cur.qty === q ? cur.value : o.back && o.cost !== undefined && cur.qty > q && cur.value >= o.cost ? won(o.cost) : won(avg * q);
  const m = s.ins('move', { ...o, back: undefined, no: s.seq('MV', o.date), qty, cost }, '정상');
  // A negative cost happens when stock may go below zero: goods left at a guessed price that turned out too high. The entry then runs the other way.
  if (counter && cost) { const inv = { a: INV[item.kind] }, c = { a: counter }, [dr, cr] = sg > 0 === cost > 0 ? [inv, c] : [c, inv], v = Math.abs(cost); post(s, { date: o.date, note: `${o.kind} ${item.name} ${q}${item.unit || ''}`, source: m.no, srcId: m.id, lines: [{ ...dr, debit: v }, { ...cr, credit: v }] }); }
  return m;
}
// What is left of every lot of an item in one warehouse (or everywhere), the one that expires first in front.
export function lots(s, item, wh) {
  const g = {};
  for (const m of s.by('move', 'item', item)) { if (!m.lot) continue; const x = g[m.lot] ??= { lot: m.lot, left: 0, in: 0, out: 0, first: m.date }, q = Math.abs(m.qty), sg = m.kind === '이동' ? (!wh ? 0 : m.warehouse === wh ? -1 : m.toWarehouse === wh ? 1 : 0) : !wh || m.warehouse === wh ? sign(m) : 0; x.left = +(x.left + sg * q).toFixed(4); if (m.status !== '취소') { if (sg > 0) x.in = +(x.in + q).toFixed(4); if (sg < 0) x.out = +(x.out + q).toFixed(4); } if (m.expiry && sign(m) > 0) x.expiry = m.expiry; if (m.date < x.first) x.first = m.date; }
  return Object.values(g).sort((a, b) => (a.expiry || '9') < (b.expiry || '9') ? -1 : (a.expiry || '9') > (b.expiry || '9') ? 1 : a.first < b.first ? -1 : 1);
}
// Goods going out: a lot that was named must have enough left; without one, items kept by lot leave from the lot that expires first.
export function issue(s, o, counter) {
  const it = s.get(o.item, 'item'); if (o.lot) { const have = lots(s, o.item, o.warehouse).find(x => x.lot === o.lot)?.left || 0; if (have < o.qty) fail(`${it?.name} LOT ${o.lot}에 남은 수량은 ${have}입니다`); return addMove(s, o, counter).cost; }
  if (!it?.lot || !s.policy('logistics', 'lotAuto')) return addMove(s, o, counter).cost; let left = o.qty, cost = 0; for (const x of lots(s, o.item, o.warehouse)) { if (!(left > 0)) break; const q = Math.min(left, x.left); if (!(q > 0)) continue; cost += addMove(s, { ...o, qty: q, lot: x.lot }, counter).cost; left = +(left - q).toFixed(4); }
  return left > 0 ? cost + addMove(s, { ...o, qty: left }, counter).cost : cost;
}
// Department/project filter of the current report; lines without the value are left out.
export const inDim = (s, l) => !s.dim || Object.entries(s.dim).every(([k, v]) => l[k] === v);
export const lineTotal = d => {
  const raw = won((d.lines || []).reduce((x, l) => x + l.qty * (l.price || 0), 0) * (d.rate && d.currency && d.currency !== 'KRW' ? d.rate : 1));
  if (d.vat === '포함') { const supply = Math.round(raw / 1.1); return { supply, tax: raw - supply, total: raw }; }
  const tax = d.vat === '영세' ? 0 : Math.floor(raw / 10); return { supply: raw, tax, total: raw + tax };
};
export const netPrice = (d, l) => (l.price || 0) * (d.rate && d.currency && d.currency !== 'KRW' ? d.rate : 1) / (d.vat === '포함' ? 1.1 : 1);
// Signed ledger balances (debit positive) by account id.
export function balances(s, { from, to, noClosing, J = s.all('journal') } = {}) {
  const b = {};
  for (const j of J) { if (j.status === '임시' || (from && j.date < from) || (to && j.date > to) || (noClosing && j.source === '손익마감')) continue; for (const l of j.lines) { if (!inDim(s, l)) continue; const x = b[l.account] ??= { d: 0, c: 0, bal: 0 }; x.d += l.debit; x.c += l.credit; x.bal += l.debit - l.credit; } }
  return b;
}
export function partnerBal(s, code, { to, dept } = {}) {
  const id = acc(s, code), b = {};
  for (const j of s.all('journal')) { if (j.status === '임시' || (to && j.date > to)) continue; for (const l of j.lines) if (l.account === id && inDim(s, l)) b[l.partner || ''] = (b[l.partner || ''] || 0) + l.debit - l.credit; }
  return b;
}
