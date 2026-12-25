import { tableTax } from './taxtable.mjs';
// Korean payroll arithmetic. Income tax follows the statutory formula, not the published
// withholding table, so results are estimates and stay editable until payroll is confirmed.
const cut = (n, u = 10) => Math.floor(n / u) * u;
export const bracket = b => { for (const [lim, r, d] of [[14e6, .06, 0], [50e6, .15, 126e4], [88e6, .24, 576e4], [150e6, .35, 1544e4], [300e6, .38, 1994e4], [500e6, .4, 2594e4], [1e9, .42, 3594e4]]) if (b <= lim) return Math.max(0, b * r - d); return b * .45 - 6594e4; };
export const earnedDeduction = g => g <= 5e6 ? g * .7 : g <= 15e6 ? 35e5 + (g - 5e6) * .4 : g <= 45e6 ? 75e5 + (g - 15e6) * .15 : g <= 100e6 ? 12e6 + (g - 45e6) * .05 : Math.min(20e6, 1475e4 + (g - 100e6) * .02);
export const earnedCredit = (tax, g) => { const c = tax <= 13e5 ? tax * .55 : 715e3 + (tax - 13e5) * .3; const cap = g <= 33e6 ? 74e4 : g <= 70e6 ? Math.max(66e4, 74e4 - (g - 33e6) * .008) : g <= 120e6 ? Math.max(5e5, 66e4 - (g - 70e6) * .5) : Math.max(2e5, 5e5 - (g - 120e6) * .5); return Math.min(c, cap); };
// np stays for existing callers: the official table already allows for the pension.
export const monthlyTax = (taxable, dep = 1, np = 0, kids = 0, pct = 100) => tableTax(taxable, dep, kids, pct);
export function insurance(taxable, r) {
  const npBase = Math.min(Math.max(taxable, r.npMin || 0), r.npMax || Infinity);
  const np = cut(Math.floor(npBase / 1000) * 1000 * r.np / 100), hi = cut(taxable * r.hi / 100), ltc = cut(hi * r.ltc / 100), ei = cut(taxable * r.ei / 100);
  return { np, hi, ltc, ei };
}
// Paid hours in a month for a week of `h` hours, the paid weekly rest included from 15 hours up: 209 for a 40 hour week.
export const monthHours = h => { const w = h > 0 && h < 40 ? h : 40; return Math.ceil((w >= 15 ? w * 1.2 : w) * 365 / 84); };
// First day of the three months before leaving. The end of a long month goes back to the last day of a short one.
export const wageFrom = leaveDate => { const e = new Date(Date.parse(leaveDate) + 864e5), y = e.getUTCFullYear(), m = e.getUTCMonth() - 3; return new Date(Date.UTC(y, m, Math.min(e.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10); };
export function severance({ joined, leaveDate, wage3, bonus = 0, annual = 0, ordinary = 0, exclDays = 0, exclPay = 0, nontax = 0, deferred = 0 }) {
  const day = 864e5, L = Date.parse(leaveDate), days = Math.round((L - Date.parse(joined)) / day) + 1;
  const span = Math.round((L + day - Date.parse(wageFrom(leaveDate))) / day);
  // Excluded leave periods drop out of both sides; the ordinary daily wage is the legal floor.
  const avg = Math.max(ordinary, (wage3 - exclPay + bonus * 3 / 12 + annual * 3 / 12) / Math.max(1, span - exclDays)), amount = days >= 365 ? cut(avg * 30 * days / 365) : 0;
  const n = Math.max(1, Math.ceil(days / 365)), ded = n <= 5 ? 1e6 * n : n <= 10 ? 5e6 + 2e6 * (n - 5) : n <= 20 ? 15e6 + 25e5 * (n - 10) : 40e6 + 3e6 * (n - 20);
  const base = Math.max(0, amount - nontax), conv = Math.max(0, base - ded) * 12 / n, cd = conv <= 8e6 ? conv : conv <= 70e6 ? 8e6 + (conv - 8e6) * .6 : conv <= 100e6 ? 452e5 + (conv - 70e6) * .55 : conv <= 300e6 ? 617e5 + (conv - 100e6) * .45 : 1517e5 + (conv - 300e6) * .35;
  return { days, avg: Math.round(avg), amount, tax: cut(bracket(conv - cd) * n / 12 * (base ? 1 - Math.min(1, deferred / base) : 1)) };
}
// Statutory annual leave (Labor Standards Act art. 60).
export function annualLeave(joined, on, basis = '입사일', start = 1) {
  const [jy, jm, jd] = joined.split('-').map(Number), [y, m, d] = on.split('-').map(Number);
  if (on < joined) return { days: 0, from: joined };
  const full = y - jy - (m < jm || (m === jm && d < jd) ? 1 : 0);
  if (full < 1) return { days: Math.min(11, (y - jy) * 12 + m - jm - (d < jd ? 1 : 0)), from: joined, years: 0 };
  if (basis === '회계연도') { const Y = m < start ? y - 1 : y, J = jm < start ? jy - 1 : jy, from = `${Y}-${String(start).padStart(2, '0')}-01`; if (Y - J <= 1) { const worked = Math.round((Date.UTC(J + 1, start - 1, 1) - Date.parse(joined)) / 864e5); return { days: Y === J ? 11 : Math.ceil(15 * worked / 365 * 2) / 2, from: Y === J ? joined : from, years: full }; } return { days: Math.min(25, 15 + Math.floor((Y - J - 1) / 2)), from, years: full }; }
  return { days: Math.min(25, 15 + Math.floor((full - 1) / 2)), from: `${jy + full}-${String(jm).padStart(2, '0')}-${String(jd).padStart(2, '0')}`, years: full };
}
export const weeklyHoliday = (hours, wage) => hours < 15 ? 0 : Math.round(Math.min(hours, 40) / 40 * 8 * wage);
