// Korean public holidays, worked out from the rules. Lunar days come from the table; years outside it have only the fixed days.
const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), dow = d => new Date(d).getUTCDay();
const LUNAR = { 2024: ['02-10', '05-15', '09-17'], 2025: ['01-29', '05-05', '10-06'], 2026: ['02-17', '05-24', '09-25'], 2027: ['02-07', '05-13', '09-15'], 2028: ['01-27', '05-02', '10-03'], 2029: ['02-13', '05-20', '09-22'], 2030: ['02-03', '05-09', '09-12'], 2031: ['01-23', '05-28', '10-01'] };
// Elections and days the government named once. Later ones are added by the company under 회사 휴일.
const ONCE = { '2024-04-10': '국회의원 선거', '2024-10-01': '임시공휴일', '2025-01-27': '임시공휴일', '2025-06-03': '대통령 선거', '2026-06-03': '지방선거', '2028-04-12': '국회의원 선거' };
const memo = {};
export function holidays(y) {
  if (memo[y]) return memo[y]; const o = {}, moved = [], put = (d, n, sub) => { if (sub && (dow(d) === 0 || sub === 2 && dow(d) === 6 || o[d])) moved.push([d, n]); o[d] = o[d] ? `${o[d]}·${n}` : n; }, L = LUNAR[y] || [];
  for (const [i, n] of [[0, '설날'], [2, '추석']]) if (L[i]) for (const k of [-1, 0, 1]) put(day(`${y}-${L[i]}`, k), k ? `${n} 연휴` : n, 1);
  for (const [d, n, sub] of [['01-01', '새해'], ['03-01', '삼일절', 2], ['05-01', '노동절', y >= 2027 && 2], ['05-05', '어린이날', 2], ...(L[1] ? [[L[1], '부처님 오신 날', 2]] : []), ['06-06', '현충일'], ...(y >= 2026 ? [['07-17', '제헌절', y >= 2027 && 2]] : []), ['08-15', '광복절', 2], ['10-03', '개천절', 2], ['10-09', '한글날', 2], ['12-25', '성탄절', 2]]) put(`${y}-${d}`, n, sub);
  for (const [d, n] of Object.entries(ONCE)) if (d.startsWith(y)) o[d] ??= n;
  for (const [d, n] of moved.sort((a, b) => a[0] < b[0] ? -1 : 1)) { let t = d; while (o[t] || !(dow(t) % 6)) t = day(t, 1); o[t] = `대체공휴일(${n.replace(' 연휴', '')})`; }
  return memo[y] = o;
}
export const holiday = d => holidays(+d.slice(0, 4))[d];
// A due date that falls on a weekend or a holiday moves to the next working day.
export const nextOpen = d => { while (!(dow(d) % 6) || holiday(d)) d = day(d, 1); return d; };
