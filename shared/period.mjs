// Moves a report period one step back or forward, and offers the usual ready-made periods.
const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), mon = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
export const lastDay = m => day(mon(m, 1) + '-01', -1);
const isEnd = d => lastDay(d.slice(0, 7)) === d;
export function step(p, n) {
  const o = { ...p };
  if (p.from && p.to) {
    if (p.from.endsWith('-01') && isEnd(p.to)) { const len = (+p.to.slice(0, 4) - +p.from.slice(0, 4)) * 12 + +p.to.slice(5, 7) - +p.from.slice(5, 7) + 1; o.from = mon(p.from, n * len) + '-01'; o.to = lastDay(mon(p.to, n * len)); }
    // A month to date steps to the whole neighbouring month.
    else if (p.from.endsWith('-01') && p.from.slice(0, 7) === p.to.slice(0, 7)) { const m = mon(p.from, n); o.from = m + '-01'; o.to = lastDay(m); }
    else { const len = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 864e5) + 1; o.from = day(p.from, n * len); o.to = day(p.to, n * len); }
  } else if (p.month) o.month = mon(p.month, n);
  else if (p.quarter && p.year) { const q = +p.year * 4 + +p.quarter - 1 + n; o.year = String(Math.floor(q / 4)); o.quarter = String(q % 4 + 1); }
  else if (p.year) o.year = String(+p.year + n);
  else for (const k of ['to', 'date']) if (p[k]) o[k] = k === 'to' && isEnd(p[k]) ? lastDay(mon(p[k], n)) : day(p[k], n);
  return o;
}
export function presets(t, keys) {
  const m = t.slice(0, 7), y = t.slice(0, 4), q = mon(y + '-01', Math.floor((+t.slice(5, 7) - 1) / 3) * 3), week = day(t, -((new Date(t).getUTCDay() + 6) % 7)), last = mon(m, -1), ly = String(y - 1);
  if (keys.includes('from') && keys.includes('to')) return [['오늘', t, t], ['이번 주', week, t], ['이번 달', m + '-01', lastDay(m)], ['지난달', last + '-01', lastDay(last)], ['최근 30일', day(t, -29), t], ['최근 3개월', day(t, -89), t], ['이번 분기', q + '-01', lastDay(mon(q, 2))], ['올해', y + '-01-01', y + '-12-31'], ['작년', ly + '-01-01', ly + '-12-31']].map(([l, from, to]) => [l, { from, to }]);
  if (keys.includes('to')) return [['오늘', t], ['지난달 말', lastDay(last)], ['지난 분기 말', lastDay(mon(q, -1))], ['작년 말', ly + '-12-31']].map(([l, to]) => [l, { to }]);
  return [];
}
