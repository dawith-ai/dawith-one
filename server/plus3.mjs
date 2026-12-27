// Commands added in 0.18 for people, general affairs and approvals. They join the command table of domain.mjs.
import { today, addDays, addMonths, dayDiff, fail } from './db.mjs'; import { post, reverse, won } from './ledger.mjs';
import { CMD, FREE, AUTO, MONTH, monthEnd, attOpen, dayOff, isLate, openDays, hoursOf, leaveState, notify, roleNotify } from './domain.mjs'; import { monthHours } from '../shared/tax.mjs';
const sumBy = (a, f) => a.reduce((x, y) => x + (Number(f(y)) || 0), 0), isDay = d => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(Date.parse(d)).toISOString().startsWith(d);
const days = text => { const L = [...new Set(String(text || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean))].sort(); if (!L.length || !L.every(isDay)) fail('날짜를 2026-03-02처럼 쉼표로 나누어 적으세요'); return L; };

// One reading of a card or finger device: the earliest of a day is the start, the latest is the end.
function punchPut(s, e, d) {
  const at = x => s.by('attend', 'employee', e.id).find(a => a.date === x); let a = at(d.date);
  if (d.kind !== '출근' && !a?.in && s.policy('hr', 'nightHours')) { const y = at(addDays(d.date, -1)); if (y?.in && !y.out && (Date.parse(`${d.date}T${d.time}Z`) - Date.parse(`${y.date}T${y.in}Z`)) / 36e5 <= s.policy('hr', 'nightHours')) a = y; }
  attOpen(s, a?.date || d.date); if (!a) return s.ins('attend', { date: d.date, employee: e.id, ...(d.kind === '퇴근' ? { out: d.time } : { in: d.time }), kind: d.kind !== '퇴근' && isLate(s, e, d.date, d.time) ? '지각' : '정상', note: '기기 기록' });
  if (a.date !== d.date) return s.upd(a.id, { out: d.time }); const v = {}, first = !a.in || d.time < a.in, last = !a.out || d.time > a.out;
  if (d.kind === '출근') { if (first) v.in = d.time; } else if (d.kind === '퇴근') { if (last) v.out = d.time; } else if (first) { v.in = d.time; if (a.in && !a.out) v.out = a.in; } else if (last && d.time !== a.in) v.out = d.time;
  if (v.in && ['정상', '지각'].includes(a.kind)) v.kind = isLate(s, e, d.date, v.in) ? '지각' : '정상'; if (Object.keys(v).length) s.upd(a.id, v);
}
const rule = (s, d) => { const L = s.all('welfarerule', r => r.kind === d.kind && (!r.rel || r.rel === d.rel)); return L.find(r => r.rel) || L[0]; };

Object.assign(AUTO, {
  punchTake(s, d) { const code = String(d.code).trim(), e = s.all('employee', e => e.status !== '퇴사' && (e.code === code || e.card && e.card === code))[0]; if (e) punchPut(s, e, d); return { ...d, code, status: e ? '반영' : '보류' }; },
  welfareFill(s, d) { const r = rule(s, d); if (d.amount === undefined || d.amount === null || d.amount === '') d = { ...d, amount: r?.amount }; if (!(d.amount >= 0)) fail('맞는 경조 규정이 없습니다. 금액을 적으세요'); return { ...d, wreath: d.wreath ?? r?.wreath }; },
});

const moveGroup = (s, r) => { const e = s.need(r.employee, 'employee'); s.upd(e.id, { group: r.group }); s.upd(r.id, { was: e.group }, '적용'); };
Object.assign(CMD, {
  groupMove(s, r) { moveGroup(s, r); return { msg: `${s.get(r.employee).name}의 근무제를 바꿨습니다` }; },
  // Annual leave plan: the employee names the days, or the company does after the reply is overdue.
  planReply(s, r, p) { const L = days(p.plan), e = s.get(r.employee); if (L.some(d => d < today())) fail('지난 날짜는 적을 수 없습니다'); const bad = L.find(d => dayOff(s, d, e)); if (bad) fail(`${bad}은(는) 쉬는 날입니다`); s.upd(r.id, { plan: L.join(', '), replied: today() }, '회신함'); roleNotify(s, 'hr', `${e.name}이(가) 연차 사용계획 ${L.length}일을 냈습니다`, 'hr/e:leaveplan'); return { msg: `${L.length}일을 냈습니다` }; },
  planFix(s, r, p) {
    const e = s.get(r.employee), L = days(p.plan || r.plan || fail('쓸 날짜를 적으세요')), have = new Set(s.by('leave', 'employee', e.id).filter(l => ['신청', '승인'].includes(l.status)).map(l => l.from)); if (r.status === '회신 대기' && r.due && r.due >= today() && !p.plan) fail('회신 기한이 남아 있습니다');
    for (const d of L) { if (d < today()) fail('지난 날짜는 적을 수 없습니다'); if (dayOff(s, d, e)) fail(`${d}은(는) 쉬는 날입니다`); } const add = L.filter(d => !have.has(d)), left = leaveState(s, e); if (s.policy('hr', 'leaveOver') && add.length > left.left - left.wait) fail(`남은 연차 ${left.left - left.wait}일보다 많습니다`);
    for (const d of add) s.ins('leave', { employee: e.id, kind: '연차', from: d, to: d, days: 1, name: r.replied ? '연차 사용계획' : '회사가 지정한 연차', okBy: s.user.name }, '승인'); s.upd(r.id, { plan: L.join(', ') }, '지정함'); notify(s, e.id, `연차 ${add.length}일이 휴가로 등록됐습니다: ${L.slice(0, 3).join(', ')}${L.length > 3 ? ' 등' : ''}`, 'portal/r:myLeave'); return { msg: `휴가 ${add.length}일을 등록했습니다` };
  },
  // Leave left over from the last leave year is paid through a pay item that falls due once.
  leavePay(s, _, p) {
    let n = 0, t = 0; const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(p.month || '') ? p.month : today().slice(0, 7); if (s.all('payslip', x => x.month === m && x.status !== '작성중').length) fail(`${m} 급여대장은 이미 확정했습니다`);
    for (const i of p.items || []) { const e = s.get(i.item, 'employee'), r = e && unused(s, e), q = Number(i.qty); if (!r || !(q > 0)) continue; if (q > r.left) fail(`${e.name}: 남은 연차 ${r.left}일보다 많습니다`); if (r.done) fail(`${e.name}: 이미 급여항목으로 넣었습니다`); const amount = won(r.daily * q); if (!amount) fail(`${e.name}: 기본급이 없습니다`); s.ins('payitem', { name: '미사용 연차수당', kind: '수당', taxable: true, calc: '정한 금액', amount, only: m, employee: e.id, leaveYear: r.from, days: q }); n++; t += amount; }
    if (!n) fail('넣을 직원이 없습니다'); return { msg: `${n}명, ${t.toLocaleString()}원을 ${m} 급여항목으로 넣었습니다. 급여대장을 다시 계산하면 들어갑니다` };
  },
  // Moves salary cost from the company to the projects people worked on. Running it again replaces the last one.
  laborPost(s, _, p) {
    const m = MONTH(p.month), rows = laborRows(s, m).filter(r => r.id), t = sumBy(rows, r => r.total); if (!s.all('payslip', x => x.month === m && x.status !== '작성중').length) fail('급여대장을 먼저 확정하세요'); if (!t) fail('승인된 배부가 없습니다');
    for (const j of s.all('journal', j => j.source === '인건비 배부' && j.srcId === m && j.status === '확정')) reverse(s, j, j.date); post(s, { date: monthEnd(m), note: `프로젝트 인건비 배부 ${m}`, source: '인건비 배부', srcId: m, lines: [...rows.filter(r => r.total).map(r => ({ a: '801', debit: r.total, project: r.id, memo: r.name })), { a: '801', credit: t, memo: '프로젝트로 배부' }] });
    return { msg: `${t.toLocaleString()}원을 프로젝트 ${rows.length}개로 나눴습니다` };
  },
  dcPay(s, _, p) { let n = 0; for (const i of p.items || []) { const e = s.get(i.item, 'employee'), q = won(Number(i.qty)); if (!e || !(q > 0)) continue; s.ins('dcledger', AUTO.dcFill(s, { date: today(), employee: e.id, amount: q, name: '산정액 납입' })); n++; } if (!n) fail('납입할 금액이 없습니다'); return { msg: `${n}명의 납입을 적었습니다. 실제 송금은 퇴직연금 사업자에게 하세요` }; },
  contractNext(s, r, p) { if (p.end && p.end < p.start) fail('종료일이 시작일보다 빠릅니다'); const { id, type, status, signature, signedAt, hash, _at, _up, _by, renews, voided, ...o } = r, x = s.ins('contract', { ...o, start: p.start, end: p.end, salary: p.salary || r.salary, round: (r.round || 1) + 1, prev: r.id }, '작성중'); return { msg: `${x.round}차 계약서를 만들었습니다. 내용을 확인하고 서명을 요청하세요`, open: ['contract', x.id] }; },
  contractVoid(s, r, p) { s.upd(r.id, { voided: today(), voidWhy: String(p.reason).slice(0, 300) }, '무효'); notify(s, r.employee, `계약서가 무효가 됐습니다: ${r.name}`, 'portal/e:contract?employee=me'); return { msg: '무효로 했습니다. 서명 기록은 그대로 남습니다' }; },
  dayMonth(s, _, p) {
    const m = MONTH(p.month), name = String(p.name || '').trim(), L = [...new Set(String(p.days || '').split(',').map(x => Number(x.trim())))].sort((a, b) => a - b), last = +monthEnd(m).slice(8), total = won(Number(p.amount)); if (!name) fail('성명을 적으세요'); if (!L.length || L.some(d => !Number.isInteger(d) || d < 1 || d > last)) fail(`일한 날은 1부터 ${last}까지 쉼표로 나누어 적으세요`); if (!(total >= L.length)) fail('한 달 합계를 확인하세요');
    const one = Math.floor(total / L.length); if (s.all('otherpay', x => x.kind === '일용' && x.name === name && x.date.startsWith(m)).length) s.warn(`${name}의 ${m} 기록이 이미 있습니다. 겹치지 않았는지 확인하세요`); L.forEach((d, i) => s.ins('otherpay', AUTO.otherTax(s, { date: `${m}-${String(d).padStart(2, '0')}`, name, kind: '일용', days: 1, amount: i === L.length - 1 ? total - one * i : one }), '작성중'));
    const lim = s.policy('hr', 'dayWarn'); if (lim && total > lim) s.warn('4대보험 가입 대상인지 확인하세요'); return { msg: `${name} ${L.length}일치를 나눠 적었습니다` };
  },
  punchMatch(s, r, p) { const e = s.get(p.employee, 'employee'); if (p.card) { if (s.all('employee', x => x.id !== e.id && x.card === r.code).length) fail('다른 직원이 쓰는 번호입니다'); s.upd(e.id, { card: r.code }); } const L = p.card ? s.all('punchlog', x => x.status === '보류' && x.code === r.code) : [r]; for (const x of L) { punchPut(s, e, x); s.upd(x.id, {}, '반영'); } return { msg: `${e.name}의 근태에 ${L.length}건을 반영했습니다` }; },
  welfareDefaults(s) { const H = new Set(s.all('welfarerule').map(r => r.kind + (r.rel || ''))), L = [['본인 결혼', '결혼', '본인', 5, true], ['자녀 결혼', '결혼', '자녀', 1, true], ['배우자 출산', '출산', '배우자', 20], ['부모 부고', '부고', '부모', 5, true], ['배우자 부고', '부고', '배우자', 5, true], ['조부모 부고', '부고', '조부모', 3], ['부모 칠순', '칠순', '부모', 1]].filter(x => !H.has(x[1] + x[2])); for (const [name, kind, rel, d, wreath] of L) s.ins('welfarerule', { name, kind, rel, days: d, amount: 0, wreath }); return { msg: L.length ? `규정 ${L.length}개를 넣었습니다. 금액은 0원이니 회사에 맞게 적으세요` : '기본 규정이 이미 있습니다' }; },
  welfareLeave(s, r, p) {
    const e = s.get(r.employee, 'employee') || fail('직원을 먼저 고르세요'), n = Math.floor(p.days || rule(s, r)?.days || 0); if (!(n > 0 && n <= 60)) fail('경조 규정에 휴가 일수가 없습니다. 일수를 적으세요'); if (r.leave && ['신청', '승인'].includes(s.get(r.leave)?.status)) fail('이미 휴가를 넣었습니다');
    let to = p.from; for (let i = 0; i < 200 && openDays(s, p.from, to, e) < n; i++) to = addDays(to, 1); const x = s.ins('leave', { employee: e.id, kind: '경조', from: p.from, to, days: n, name: r.name, okBy: s.user.name }, '승인'); s.upd(r.id, { leave: x.id }); notify(s, e.id, `경조휴가 ${n}일이 등록됐습니다`, 'portal/r:myLeave'); return { msg: `${p.from}부터 ${to}까지 ${n}일을 등록했습니다` };
  },
  welfareShare(s, r) { if (r.shared && s.get(r.shared)) fail('이미 알렸습니다'); const x = s.ins('congrats', { date: r.date, kind: { 돌: '돌잔치' }[r.kind] || (['결혼', '부고', '칠순', '출산'].includes(r.kind) ? r.kind : fail('이 구분은 경조사 안내에 올릴 수 없습니다')), name: `${s.get(r.employee)?.name || ''} ${r.name}`.trim(), employee: r.employee }); s.upd(r.id, { shared: x.id }); return { msg: '포털 경조사 안내에 올렸습니다. 장소와 계좌는 그 화면에서 적으세요' }; },
  // "지출결의서 100만원 미만은 부서장, 100만원 이상은 부서장 대표" → one rule for each clause.
  ruleDraft(s, _, p) {
    const F = s.all('form').sort((a, b) => b.name.length - a.name.length), E1 = s.all('employee', e => e.status === '재직'), U = { 천: 1e3, 만: 1e4, 십만: 1e5, 백만: 1e6, 천만: 1e7, 억: 1e8 }, out = []; let form;
    for (const line of String(p.text || '').split(/\n|,|;|(?<=까지)\s|\.\s/).map(x => x.trim()).filter(Boolean)) {
      const f = F.find(f => line.includes(f.name)); if (f) form = f; let min, max; for (const m of line.matchAll(/([\d.,]+)\s*(천만|백만|십만|만|천|억)?\s*원?\s*(이상|초과|부터|미만|이하)/g)) { const v = Math.round(Number(m[1].replaceAll(',', '')) * (U[m[2]] || 1)); if (!(v > 0)) continue; if (['이상', '부터'].includes(m[3])) min = v; else if (m[3] === '초과') min = v + 1; else max = m[3] === '이하' ? v + 1 : v; }
      const rest = f ? line.replace(f.name, '') : line, who = [...['부서장', '회계', '대표'].map(w => [rest.indexOf(w), w]), ...E1.filter(e => e.name.length > 1).map(e => [rest.indexOf(e.name), e.code])].filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0]).map(x => x[1]); if (!who.length) fail(`"${line.slice(0, 40)}"에서 결재할 사람을 찾지 못했습니다. 부서장, 회계, 대표나 직원 이름을 적으세요`); if (min && max && min >= max) fail(`"${line.slice(0, 40)}"의 금액 범위를 확인하세요`);
      out.push({ form: form?.id, min, max, line: who.join(','), name: `${form?.name || '모든 양식'} ${[min && `${min.toLocaleString()}원 이상`, max && `${max.toLocaleString()}원 미만`].filter(Boolean).join(' ')}`.trim() });
    }
    if (!out.length) fail('규정 문장을 적으세요'); for (const r of out) s.ins('approvalrule', r); return { msg: `전결규정 ${out.length}개를 만들었습니다. 목록에서 금액과 결재선을 확인하세요` };
  },
});
Object.assign(FREE, { leavePay: ['hr', 3], laborPost: ['hr', 3], dcPay: ['hr', 3], dayMonth: ['hr', 3], welfareDefaults: ['ga', 2], ruleDraft: ['approval', 3] });

// Leave of the year that ended last, which is what unused-leave pay is owed for.
export function unused(s, e) {
  const now = leaveState(s, e), on = addDays(now.from, -1); if (now.from <= e.joined || on < e.joined) return null; const a = leaveState(s, e, on), left = a.total - a.used; if (!(left > 0)) return null;
  const L = s.all('leaveplan', x => x.employee === e.id && x.date >= a.from && x.date <= a.end), pushed = L.some(x => x.round === '1차 촉구') && L.some(x => x.round === '2차 지정'), it = s.all('payitem', i => i.employee === e.id && i.leaveYear === a.from)[0], h = hoursOf(s, e) || 40;
  return { from: a.from, end: a.end, left, pushed, done: it?.only, daily: (e.baseSalary || 0) / monthHours(h) * Math.min(40, h) / 5 };
}
// Salary of a month by project: what was assigned, and the rest spread in the same proportion.
export function laborRows(s, m) {
  const P = s.all('payslip', x => x.month === m), g = {}; for (const a of s.all('alloc', a => a.month === m && a.status === '승인')) g[a.project] = (g[a.project] || 0) + (P.find(x => x.employee === a.employee)?.gross || 0) * a.percent / 100;
  const all = sumBy(P, x => x.gross), direct = sumBy(Object.values(g), x => x), rest = all - direct, L = Object.entries(g).map(([id, v]) => ({ id, name: s.get(id)?.name, direct: won(v), share: direct ? v / direct : 0 })); let left = won(rest);
  L.forEach((r, i) => { r.common = i === L.length - 1 ? left : won(rest * r.share); left -= r.common; r.total = r.direct + r.common; }); return L.length ? L : [{ name: '배부하지 않음', direct: 0, share: 0, common: won(rest), total: won(rest) }];
}
// Once the last day has passed: the person is marked as gone, can no longer sign in, and the administrators hear what is left behind.
export function leavers(s) {
  const t = today(), L = s.all('employee', e => e.left && e.left < t && e.gone !== e.left), off = [], keep = [], rest = {}; if (!L.length) return [];
  const add = (k, n) => { if (n) rest[k] = (rest[k] || 0) + n; }, docs = s.all('doc', d => d.status === '진행중');
  for (const e of L) {
    s.upd(e.id, { gone: e.left }, '퇴사'); const u = s.db.prepare('SELECT id,role FROM users WHERE company=? AND emp=? AND active=1').get(s.co, e.id);
    if (u && u.role === 'admin') keep.push(e.name); else if (u && s.policy('hr', 'leaverOff')) { s.db.prepare('UPDATE users SET active=0 WHERE id=?').run(u.id); s.db.prepare('DELETE FROM sessions WHERE user=?').run(u.id); for (const k of ['aigrant', 'pair']) for (const r of s.all(k, r => r.user === u.id)) s.del(r.id); s.audit('system', '퇴사자 계정 끔', e.name, e.left); off.push(u.id); }
    add('결재할 문서', docs.filter(d => d.steps[d.idx]?.emp === e.id).length); add('끝나지 않은 업무', s.all('task', x => x.assignee === e.id && !['완료', '보류'].includes(x.status)).length); add('부서장으로 있는 부서', s.all('dept', d => d.head === e.id).length); add('반복 업무', s.all('repeat', r => r.status === '사용' && r.assignee === e.id).length);
  }
  const R = Object.entries(rest).map(([k, n]) => `${k} ${n}건`), who = L[0].name + (L.length > 1 ? ` 외 ${L.length - 1}명` : ''), say = [off.length && '계정을 껐습니다', keep.length && `${keep.join(', ')}님은 전체 관리자라 계정을 끄지 않았습니다`, R.length && `다른 사람에게 넘기세요: ${R.join(', ')}`].filter(Boolean);
  if (say.length) for (const u of s.db.prepare("SELECT id FROM users WHERE company=? AND role='admin' AND active=1").all(s.co)) s.ins('notif', { user: u.id, text: `퇴사 ${who}. ${say.join('. ')}`, link: rest['결재할 문서'] ? 'approval/p:approval?box=all' : rest['끝나지 않은 업무'] ? 'work/e:task' : 'system/p:perm', at: new Date().toISOString() }, '새');
  return off;
}
export function dailyHr(s) {
  leavers(s);
  const t = today(); for (const r of s.all('groupmove', r => r.status === '예정' && r.date <= t)) if (s.get(r.employee)) moveGroup(s, r);
  for (const r of s.all('order2', r => r.status === '예정' && r.wait && r.date <= t)) s.step(() => { if (s.get(r.employee)) CMD.hrOrderApply(s, r); });
  const d = s.policy('hr', 'payDay'), next = s.policy('hr', 'payNext'); for (const add of [0, 1]) { const ym = addMonths(t.slice(0, 8) + '01', add).slice(0, 7), last = monthEnd(ym), pay = `${ym}-${String(Math.min(d, +last.slice(8))).padStart(2, '0')}`; if (dayDiff(t, pay) !== 3) continue; const m = next ? addMonths(ym + '-01', -1).slice(0, 7) : ym, L = s.all('payslip', x => x.month === m); if (s.all('payslip').length && !L.some(x => x.status !== '작성중')) roleNotify(s, 'hr', `급여 지급일이 3일 남았습니다. ${m} 급여대장을 ${L.length ? '확정하세요' : '만들고 확정하세요'}`, `hr/r:payroll?month=${m}`); }
}
