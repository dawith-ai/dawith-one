// Monthly withholding table for wages (근로소득 간이세액표), kept as the rule that reproduces it: all 7,117 cells of the official file match (hash check in test/tax.test.mjs).
// When the decree changes, re-parse the new file and update the constants, SOURCE and the test together.
export const SOURCE = {
  title: '근로소득 간이세액표', law: '소득세법 시행령 제189조제1항, 제194조 및 별표 2', amended: '대통령령 제36129호, 2026. 2. 27.', from: '2026-03-01', checked: '2026-12-24',
  page: 'https://www.law.go.kr/법령별표서식/(소득세법시행령,별표2)', file: '[별표 2] 근로소득 간이세액표(제189조제1항 관련)(소득세법 시행령).pdf', sha256: 'c44336229449474a27e0391a8232481fddd456b3ecec02e0d52e3948654b7832',
};
const cut = n => Math.floor(n / 10 + 1e-7) * 10;
// Above 10,000,000 won a month: [over, rate, amount added to the 10,000,000 row]
const OVER = [[87e6, .45, 31034600], [45e6, .42, 13394600], [30e6, .4, 7394600], [28e6, .98 * .4, 6610600], [14e6, .98 * .38, 1397000], [1e7, .98 * .35, 25000]];
// One table cell for 1 to 11 dependants. Rows are 5, 10 or 20 thousand won wide and taxed at their midpoint. The table's own basis differs from year-end law: pension 4.5% up to 4,490,000 won, older wage tax credit.
function cell(pay, n) {
  if (pay < 77e4) return 0;
  const w = pay < 15e5 ? 5e3 : pay < 3e6 ? 1e4 : 2e4, m = pay >= 1e7 ? 1e7 : Math.floor(pay / w) * w + w / 2, g = m * 12, low = g <= 45e6, mid = g <= 70e6;
  const earned = g <= 5e6 ? g * .7 : g <= 15e6 ? 35e5 + (g - 5e6) * .4 : low ? 75e5 + (g - 15e6) * .15 : g <= 1e8 ? 12e6 + (g - 45e6) * .05 : 1475e4 + (g - 1e8) * .02;
  const special = (n === 1 ? 31e5 + g * (low ? .04 : mid ? .015 : .005) : n === 2 ? 36e5 + g * (low ? .04 : mid ? .02 : .01) : 5e6 + g * (low ? .07 : mid ? .05 : .03) + Math.max(0, g - 4e7) * .04) - (low ? Math.max(0, g - 3e7) * .05 : 0);
  const base = Math.max(0, g - earned - 15e5 * n - special - cut(Math.floor(Math.min(m, 449e4) / 1e3) * 45) * 12);
  const t = base <= 14e6 ? base * .06 : base <= 5e7 ? base * .15 - 126e4 : base <= 88e6 ? base * .24 - 576e4 : base * .35 - 1544e4;
  const credit = Math.min(t <= 5e5 ? t * .55 : 275e3 + (t - 5e5) * .3, g <= 55e6 ? 66e4 : mid ? Math.max(63e4, 66e4 - (g - 55e6) / 2) : Math.max(5e5, 63e4 - (g - 7e7) / 2));
  const v = cut((t - credit) / 12); return v < 1000 ? 0 : v;
}
// pay: taxable monthly pay. dep: dependants including the employee. kids: how many of them are 8 to 20 years old. pct: 80, 100 or 120, the employee's choice.
export function tableTax(pay, dep = 1, kids = 0, pct = 100) {
  const n = Math.max(1, Math.floor(dep) || 1), k = Math.max(0, Math.floor(kids) || 0); let v = cell(pay, Math.min(n, 11));
  if (n > 11) v -= (cell(pay, 10) - v) * (n - 11);
  const o = OVER.find(x => pay > x[0]); if (o) v += o[2] + (pay - o[0]) * o[1];
  v = cut(cut(Math.max(0, v - (k > 2 ? 45830 + (k - 2) * 33330 : [0, 20830, 45830][k]))) * pct / 100);
  return v < 1000 ? 0 : v; // under 1,000 won is not withheld (소득세법 제86조제1호)
}
