// Commands added in 0.18 for stock valuation, purchasing, outside processing, rental and visits. They join the command table of domain.mjs.
import { today, addDays, addMonths, fail } from './db.mjs';
import { post, addMove, issue, stock, sign, balances, acc, won, openPeriod, needAcc, INV, COGS } from './ledger.mjs';
import { CMD, FREE, AUTO, MONTH, monthEnd, explode } from './domain.mjs';
const sumBy = (a, f) => a.reduce((x, y) => x + (Number(f(y)) || 0), 0), q4 = v => +v.toFixed(4);
const endOf = month => { const e = monthEnd(MONTH(month)); if (month > today().slice(0, 7)) fail('아직 오지 않은 달입니다'); return e < today() ? e : today(); };

// Month-end value of every item by the method the company chose, next to the value the books hold now.
export function valueTargets(s, month) {
  const to = endOf(month), before = addDays(month + '-01', -1), how = s.policy('logistics', 'valuation'), open = stock(s, before), end = stock(s, to), M = Map.groupBy(s.all('move', m => m.date <= to && m.kind !== '이동' && !m.adj), m => m.item), rows = [];
  for (const it of s.all('item')) {
    const e = end[it.id]; if (!e) continue; const qty = q4(e.qty), L = M.get(it.id) || [], cur = L.filter(m => m.date > before), o = open[it.id] || { qty: 0, value: 0 }; let target = 0; if (qty < 0) continue;
    if (qty > 0 && how === '선입선출법') { let left = qty; for (const m of L.filter(m => sign(m) > 0 && m.status !== '취소').sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.no < b.no ? 1 : -1)) { if (!(left > 0)) break; const n = Math.abs(m.qty), u = Math.min(left, n); target += (m.cost || 0) * u / n; left = q4(left - u); } if (left > 0) target += left * (it.inPrice || 0); }
    else if (qty > 0 && how === '후입선출법') { let left = qty; for (const [n, v] of [[o.qty, o.value], ...cur.filter(m => sign(m) > 0 && m.status !== '취소').sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.no < b.no ? -1 : 1).map(m => [Math.abs(m.qty), m.cost || 0])]) { if (!(left > 0)) break; if (!(n > 0)) continue; const u = Math.min(left, n); target += v * u / n; left = q4(left - u); } if (left > 0) target += left * (it.inPrice || 0); }
    else if (qty > 0) { let Q = o.qty, V = o.value; for (const m of cur) { const sg = sign(m); if (how === '이동평균법' || sg > 0 || m.status === '취소') { Q += sg * Math.abs(m.qty); V += sg * (m.cost || 0); } } target = how === '이동평균법' ? V : Q > 0 ? V / Q * qty : e.value; }
    target = won(target); if (qty || e.value) rows.push({ item: it.id, kind: it.kind, qty, now: won(e.value), target, gap: target - won(e.value) });
  }
  return { rows, to, how };
}
export const nrvRows = (s, to) => { const st = stock(s, to); return s.all('item', i => i.nrv > 0 && st[i.id]?.qty > 0).map(i => { const x = st[i.id], net = won(x.qty * i.nrv); return { item: i.id, qty: q4(x.qty), unit: won(x.value / x.qty), nrv: i.nrv, value: won(x.value), net, loss: Math.max(0, won(x.value) - net) }; }); };
export const nrvHeld = (s, to) => { const a = s.all('account').find(a => a.code === '168'); return a ? -(balances(s, { to })[a.id]?.bal || 0) : 0; };
const meters = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return Math.round(12742000 * Math.asin(Math.sqrt(x))); };

Object.assign(AUTO, {
  // One row per parcel, so a list from the courier can be pasted in through the import page.
  trackFill(s, d) { const no = String(d.req).trim(), r = s.all('outreq', r => r.no === no)[0] || fail(`출고 요청 ${no}을(를) 찾을 수 없습니다`); if (['반려', '취소'].includes(r.status)) fail(`${no}은(는) ${r.status}된 요청입니다`); s.upd(r.id, { carrier: d.carrier, tracking: d.tracking }); return { ...d, req: no, date: d.date || today() }; },
});

// What was sent, not what the BOM says today: it may have been changed since.
const sentOf = (s, r) => r.sentMat?.L || explode(s, r.item, r.qty) || [];
Object.assign(CMD, {
  valueFix(s, _, p) {
    const month = String(p.month || ''), { rows, to, how } = valueTargets(s, month); openPeriod(s, to); let n = 0, t = 0;
    for (const r of rows) { if (!r.gap) continue; const it = s.get(r.item), a = INV[it.kind], c = COGS[it.kind] || '455', m = s.ins('move', { no: s.seq('MV', to), date: to, kind: '조정', warehouse: s.by('move', 'item', it.id).at(-1).warehouse, item: it.id, qty: 0, cost: 0, adj: r.gap, ref: `원가 맞춤 ${month}`, note: how }, '정상'); post(s, { date: to, kind: '결산', note: `${how} 원가 맞춤 ${it.name}`, source: m.no, srcId: m.id, lines: r.gap > 0 ? [{ a, debit: r.gap }, { a: c, credit: r.gap }] : [{ a: c, debit: -r.gap }, { a, credit: -r.gap }] }); n++; t += r.gap; }
    return { msg: n ? `${n}개 품목의 재고 금액을 ${how}으로 맞췄습니다(합계 ${t.toLocaleString()}원)` : `재고 금액이 이미 ${how}과 같습니다` };
  },
  nrvPost(s, _, p) {
    const to = endOf(String(p.month || '')), want = sumBy(nrvRows(s, to), r => r.loss), d = want - nrvHeld(s, to); if (!d) fail('더 잡거나 되돌릴 평가손실이 없습니다'); needAcc(s, '168', '재고자산평가충당금', '재고자산'); needAcc(s, '456', '재고자산평가손실', '매출원가');
    post(s, { date: to, kind: '결산', note: `재고 저가평가 ${p.month}`, source: '저가평가', lines: d > 0 ? [{ a: '456', debit: d }, { a: '168', credit: d }] : [{ a: '168', debit: -d }, { a: '456', credit: -d }] }); return { msg: d > 0 ? `평가손실 ${d.toLocaleString()}원을 잡았습니다` : `평가손실 ${(-d).toLocaleString()}원을 되돌렸습니다` };
  },
  visitHere(s, r, p) {
    const at = { lat: Number(p.lat), lng: Number(p.lng) }; if (!p.lat || !p.lng || !(Math.abs(at.lat) <= 90) || !(Math.abs(at.lng) <= 180)) fail('위치를 받지 못했습니다. 브라우저에서 위치 권한을 허용하세요'); const c = s.get(r.partner, 'partner'), on = new Date(Date.now() + 324e5).toISOString().slice(0, 16).replace('T', ' ');
    if (!c) { s.upd(r.id, { spot: `${on} 위치를 남김` }); return { msg: '위치를 남겼습니다. 거래처를 적으면 거리도 확인합니다' }; } if (!c.lat || !c.lng) { s.upd(c.id, { lat: String(at.lat), lng: String(at.lng) }); s.upd(r.id, { spot: `${on} 거래처 기준 위치로 저장` }); return { msg: `${c.name}의 위치가 없어 지금 위치를 기준으로 저장했습니다` }; }
    const m = meters({ lat: Number(c.lat), lng: Number(c.lng) }, at), far = m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`; s.upd(r.id, { spot: `${on} 거래처에서 ${far}` }); return { msg: `거래처에서 ${far} 떨어진 곳입니다` };
  },
  // ── purchasing ──
  preqToRfq(s, r) { let n = 0; const miss = []; for (const l of r.lines) { const it = s.get(l.item), partner = r.partner || it?.supplier; if (!partner) { miss.push(it?.name); continue; } if (s.all('rfq', q => q.preq === r.no && q.item === l.item && q.partner === partner).length) continue; s.ins('rfq', { no: s.seq('RQ', today()), date: today(), item: l.item, qty: l.qty, partner, preq: r.no, name: r.no }, '요청'); n++; } if (miss.length) s.warn(`주거래처가 없어 건너뛴 품목: ${miss.join(', ')}`); if (!n) fail(miss.length ? '구매요청에 희망 공급사를 적거나 품목에 주거래처를 적으세요' : '이미 견적을 요청했습니다'); return { msg: `견적 요청 ${n}건을 만들었습니다` }; },
  rfqCopy(s, r, p) { const partner = s.need(p.partner, 'partner').id; if (s.all('rfq', q => q.item === r.item && q.date === r.date && q.partner === partner).length) fail('같은 날 이 공급사에 이미 요청했습니다'); const x = s.ins('rfq', { no: s.seq('RQ', today()), date: r.date, item: r.item, qty: r.qty, partner, preq: r.preq, name: r.name }, '요청'); return { msg: `견적 요청 ${x.no}을(를) 만들었습니다`, open: ['rfq', x.id] }; },
  // ── outside processing: materials wait in the partner's warehouse and become the product when it comes back ──
  subconOut(s, r, p) {
    if (r.sent) fail('이미 사급 자재를 보냈습니다'); if (r.wo) fail('생산오더에 이어진 외주는 자재를 생산오더에서 투입합니다'); const L = explode(s, r.item, r.qty) || fail('이 품목의 BOM을 먼저 등록하세요'), st = stock(s), date = p.date || today(), matCost = won(sumBy(L, m => m.qty * (st[m.item]?.qty > 0 ? st[m.item].value / st[m.item].qty : s.get(m.item)?.inPrice || 0)));
    for (const m of L) addMove(s, { date, kind: '이동', warehouse: p.warehouse, toWarehouse: p.to, item: m.item, qty: m.qty, partner: r.partner, ref: r.no }); s.upd(r.id, { sent: p.to, matCost, sentMat: { L, cost: matCost } }); return { msg: `자재 ${L.length}가지를 외주 창고로 보냈습니다` };
  },
  subconBack(s, r, p) { if (!r.sent) fail('보낸 사급 자재가 없습니다'); for (const m of sentOf(s, r)) addMove(s, { date: p.date || today(), kind: '이동', warehouse: r.sent, toWarehouse: p.warehouse, item: m.item, qty: m.qty, partner: r.partner, ref: r.no }); s.upd(r.id, { sent: undefined, matCost: undefined, sentMat: undefined }); return { msg: '사급 자재를 돌려받았습니다' }; },
  subconIn(s, r, p) {
    if (!r.sent) fail('사급 자재를 먼저 보내세요. 자재를 보내지 않은 외주는 입고만 누르면 됩니다'); const got = Number(p.qty), date = p.date || today(); if (!(got > 0) || got > r.qty) fail(`받은 수량은 0보다 크고 ${r.qty} 이하여야 합니다`);
    const mat = sumBy(sentOf(s, r), m => issue(s, { date, kind: '출고', warehouse: r.sent, item: m.item, qty: m.qty, ref: r.no }, '169')), fee = won(got * (r.price || 0)), m = addMove(s, { date, kind: '입고', warehouse: p.warehouse, item: r.item, qty: got, cost: mat + fee, partner: r.partner, lot: r.no, ref: r.no });
    if (mat + fee) post(s, { date, note: `외주 입고 ${r.no}`, source: r.no, srcId: m.id, lines: [{ a: INV[s.get(r.item).kind], debit: mat + fee }, { a: '169', credit: mat }, { a: '533', credit: fee }] }); s.upd(r.id, { got, matCost: mat, inDate: date }, '입고'); return { msg: `${got}개를 입고했습니다. 개당 원가 ${won((mat + fee) / got).toLocaleString()}원` };
  },
  moldCheck(s, r, p) { if (!p.date) fail('점검일을 적으세요'); s.upd(r.id, { checked: r.shots || 0, checkedAt: p.date, checks: [...(r.checks || []), { on: p.date, shots: r.shots || 0, note: p.note, by: s.user?.name }].slice(-100) }); return { msg: '점검을 기록했습니다. 점검 주기를 여기서부터 다시 셉니다' }; },
  rassetBulk(s, _, p) {
    const n = Number(p.count), from = Number(p.from), pre = String(p.prefix || '').trim(); if (!p.name || !pre) fail('자산명과 시리얼 앞글자를 적으세요'); if (!Number.isInteger(n) || n < 1 || n > 300) fail('한 번에 1대부터 300대까지 등록합니다'); if (!Number.isInteger(from) || from < 0) fail('시작 번호를 확인하세요'); if (p.item) s.need(p.item, 'item'); if (p.acquired && !/^\d{4}-\d\d-\d\d$/.test(p.acquired)) fail('취득일을 확인하세요');
    const H = new Set(s.all('rasset').map(a => a.serial)), w = Math.max(3, String(from + n - 1).length), S = Array.from({ length: n }, (_, i) => pre + String(from + i).padStart(w, '0')), dup = S.find(x => H.has(x)); if (dup) fail(`시리얼 ${dup}이(가) 이미 있습니다`); const num = v => v > 0 ? Number(v) : undefined;
    for (const serial of S) s.ins('rasset', { serial, name: String(p.name), item: p.item || undefined, acquired: p.acquired || undefined, cost: num(p.cost), life: num(p.life), place: p.place ? String(p.place) : undefined }, '가용'); return { msg: `${n}대를 등록했습니다` };
  },
});
Object.assign(FREE, { valueFix: ['accounting', 3], nrvPost: ['accounting', 3], rassetBulk: ['rental', 2] });
