// Commands added in 0.18 for work, portal and system screens. They join the command table of domain.mjs.
import { today, addDays, addMonths, fail } from './db.mjs'; import { won, partnerBal } from './ledger.mjs';
import { CMD, FREE, AUTO, notify, roleNotify } from './domain.mjs'; import { plSum } from './reports.mjs';
const sumBy = (a, f) => a.reduce((x, y) => x + (Number(f(y)) || 0), 0), isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

// "김철수, 0012" → employee ids. A name that two people share has to be written as an employee number.
export function people(s, text) {
  const L = s.all('employee', e => e.status !== '퇴사'), out = new Set();
  for (const w of String(text || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean)) { const hit = L.filter(e => e.code === w).concat(L.filter(e => e.name === w)); if (!hit.length) fail(`"${w}"이라는 직원이 없습니다`); if (hit.length > 1 && hit[0].code !== w) fail(`이름이 "${w}"인 직원이 ${hit.length}명입니다. 사번으로 적으세요`); out.add(hit[0].id); }
  return [...out];
}
// Who may open a guarded record: its writer, the people named, the department chosen, and full administrators for company papers.
export const mayView = (s, r, c) => r._by === c.user.id || r.type !== 'vault' && c.user.role === 'admin' || !!c.emp && !!r.allow?.includes(c.emp) || r.type !== 'vault' && (!r.who || r.who === '모든 직원' || r.who === '정한 부서와 사람' && !!r.dept && (e => !!e && [e.dept, e.dept2].includes(r.dept))(s.get(c.emp, 'employee')));
// The head of the department a report's writer belongs to; heads answer to the department above.
export function leadOf(s, emp) { const seen = new Set(); for (let d = s.get(s.get(emp, 'employee')?.dept, 'dept'); d && !seen.has(d.id); d = s.get(d.parent, 'dept')) { seen.add(d.id); if (d.head && d.head !== emp) return d.head; } }
const empOf = (s, user) => s.db.prepare('SELECT emp FROM users WHERE id=? AND company=?').get(user, s.co)?.emp;
export const leads = (s, r, emp) => !!emp && leadOf(s, empOf(s, r._by)) === emp;
// Everyone in the departments a person heads, and in the departments below them.
export function teamOf(s, emp) { const D = s.all('dept'), in_ = new Set(D.filter(d => d.head === emp).map(d => d.id)); for (let n = -1; n !== in_.size;) { n = in_.size; for (const d of D) if (in_.has(d.parent)) in_.add(d.id); } return s.all('employee', e => e.status !== '퇴사' && in_.has(e.dept)); }

Object.assign(AUTO, {
  viewers(s, d) { const o = { ...d, allow: people(s, d.people) }; if (d.who === '정한 부서와 사람' && !d.dept && !o.allow.length) fail('볼 부서나 볼 사람을 정하세요'); if (!o.allow.length) o.allow = undefined; /* an edit is merged into the old record, so the key has to be there to clear it */ return o; },
  taskAfter(s, d, id) { const seen = new Set(); for (let t = d.after; t; t = s.get(t, 'task')?.after) { if (t === id || seen.has(t)) fail('선행 업무가 서로 물려 있습니다. 순서를 다시 확인하세요'); seen.add(t); } return d; },
  appraise(s, d, id) {
    if (!isMonth(d.month)) fail('월은 2026-12처럼 적으세요'); if (s.all('appraisal', a => a.id !== id && a.month === d.month && a.employee === d.employee).length) fail('이 달의 평가가 이미 있습니다');
    const lines = d.lines?.length ? d.lines : s.all('rubric').sort((a, b) => (a.order || 0) - (b.order || 0)).map(r => ({ name: r.name, points: r.points, memo: r.how })); if (!lines.length) fail('업무관리 › 평가 기준을 먼저 등록하거나 항목을 한 줄 이상 적으세요');
    for (const l of lines) if (l.got > l.points) fail(`${l.name}: 배점 ${l.points}점보다 높습니다`); return { ...d, lines, score: sumBy(lines, l => l.got) };
  },
});

// Score of each department (or person) in a month. Targets reached count for the share set by policy, deadlines kept for the rest.
const pct = (a, b) => b ? Math.round(a / b * 1000) / 10 : 0, grade = n => n >= 100 ? 'S' : n >= 90 ? 'A' : n >= 75 ? 'B' : 'C';
export function deptScores(s, m) {
  const w = s.policy('score', 'goalWeight'), by = Object.groupBy(s.all('kpi', k => k.month === m), k => k.dept || '');
  return Object.entries(by).map(([d, v]) => { const tw = sumBy(v, k => k.weight || 1), kpi = sumBy(v, k => Math.min(120, pct(k.actual || 0, k.target)) * (k.weight || 1)) / tw, em = new Set(s.all('employee', e => e.dept === d).map(e => e.id)), L = s.all('task', t => em.has(t.assignee) && t.due?.startsWith(m)), due = L.length ? pct(L.filter(t => t.status === '완료').length, L.length) : 100, score = +(kpi * w / 100 + due * (100 - w) / 100).toFixed(1); return { dept: d, name: s.get(d)?.name || '(부서 없음)', kpi: +kpi.toFixed(1), due, score, grade: grade(score) }; });
}
export function personScores(s, m, who) {
  const D = Object.fromEntries(deptScores(s, m).map(r => [r.dept, r])), T = Object.groupBy(s.all('task', t => t.due?.startsWith(m) && t.status !== '보류'), t => t.assignee || ''), day = t => new Date(Date.parse(t) + 324e5).toISOString().slice(0, 10), w = s.policy('score', 'goalWeight');
  return who.map(e => { const L = T[e.id] || [], done = L.filter(t => t.status === '완료'), ok = done.filter(t => day(t._up) <= t.due).length, k = D[e.dept]?.kpi, due = L.length ? pct(done.length, L.length) : undefined, score = k === undefined ? due : +(k * w / 100 + (due ?? 100) * (100 - w) / 100).toFixed(1); return { employee: e.id, name: e.name, dept: s.get(e.dept)?.name, n: L.length, done: done.length, ok, late: L.filter(t => t.status !== '완료' && t.due < today()).length, due, kpi: k, score, grade: score === undefined ? '' : grade(score), eval: s.by('appraisal', 'employee', e.id).find(a => a.month === m && a.status === '확정')?.score }; });
}

Object.assign(CMD, {
  reportUp(s, r, _, ctx) { if (r._by !== ctx.user.id) fail('내가 쓴 보고만 올릴 수 있습니다', 403); const to = leadOf(s, ctx.emp) || fail('올릴 팀장이 없습니다. 인사 › 부서에서 부서장을 정하세요'); s.upd(r.id, { to }, '올림'); notify(s, to, `업무 보고: ${r.author || ctx.user.name} ${r.name}`, 'work/e:report?open=' + r.id); return { msg: `${s.get(to).name}에게 올렸습니다` }; },
  reportSeen(s, r, p, ctx) { s.upd(r.id, { reply: p.reply, seen: today(), seenBy: ctx.user.name }, '확인'); const e = empOf(s, r._by); if (e) notify(s, e, `업무 보고를 확인했습니다: ${r.name}`, 'work/e:report?open=' + r.id); return { msg: '확인했습니다' }; },
  orgMove(s, _, p, ctx) {
    const to = p.dept && s.need(p.dept, 'dept'), ids = (Array.isArray(p.ids) ? p.ids : []).slice(0, 500); if (!ids.length) fail('옮길 사람을 고르세요'); if (!to) fail('옮길 부서를 고르세요'); let n = 0;
    for (const id of ids) { const e = s.need(id, 'employee'); if (e[p.second ? 'dept2' : 'dept'] === to.id) continue; if (p.second && e.dept === to.id) fail(`${e.name}: 이미 이 부서 소속입니다`); s.upd(id, p.second ? { dept2: to.id } : { dept: to.id, ...(e.dept2 === to.id ? { dept2: undefined } : {}) }); s.audit('hr', p.second ? '겸직 지정' : '부서 이동', e.name, `${s.get(e.dept)?.name || '없음'} → ${to.name}`); n++; }
    return { msg: `${n}명을 ${to.name}${p.second ? '에 겸직으로 넣었습니다' : '(으)로 옮겼습니다'}` };
  },
  orgAlone(s, _, p) { const e = s.need(p.id, 'employee'); if (!e.dept2) fail('겸직이 없습니다'); s.upd(e.id, { dept2: undefined }); return { msg: `${e.name}의 겸직을 풀었습니다` }; },
  // People keep their own phone number up to date; everything else on the card goes through a request.
  myTel(s, _, p, ctx) { const e = s.get(ctx.emp, 'employee') || fail('직원 정보와 연결된 계정이 아닙니다'), tel = String(p.tel || '').trim(), em = String(p.emergency || '').trim(); if (!/^[\d+\-() ]{8,20}$/.test(tel)) fail('휴대폰 번호를 확인하세요'); s.upd(e.id, { tel, ...(em ? { emergency: em.slice(0, 60) } : {}) }); return { msg: '내 번호를 바꿨습니다' }; },
  scoreSave(s, _, p, ctx) { const m = isMonth(p.month) ? p.month : fail('월을 고르세요'), rows = deptScores(s, m); if (!rows.length) fail('이 달에 등록한 핵심지표가 없습니다'); const old = s.all('scorelog', x => x.month === m)[0], v = { month: m, rows, by: ctx.user.name, at: today(), weight: s.policy('score', 'goalWeight') }; old ? s.upd(old.id, v) : s.ins('scorelog', v); return { msg: `${m} 성적표를 보관했습니다. 나중에 지표를 고쳐도 보관한 점수는 그대로입니다` }; },
  permSign(s, _, p, ctx) { const q = quarter(today()), U = people2(s); if (s.all('permsign', x => x.quarter === q && x.user === ctx.user.id).length) fail(`${q} 확인 서명을 이미 했습니다`); s.ins('permsign', { quarter: q, user: ctx.user.id, by: ctx.user.name, at: today(), n: U.length, admins: U.filter(u => u.role === 'admin').length, memo: String(p.memo || '').slice(0, 300) }); s.audit('system', '권한 확인 서명', q, `사용자 ${U.length}명`); return { msg: `${q} 권한을 확인했다고 서명했습니다` }; },
  agentCheck(s, r) {
    const n = r.handover || 14, end = r.end || addDays(today(), n), from = addDays(end, -n), who = s.all('employee', e => e.status === '재직' && s.db.prepare("SELECT 1 FROM users WHERE company=? AND emp=? AND role='admin' AND active=1").get(s.co, e.id))[0]?.id;
    const L = [['맡긴 범위와 남은 일 목록 받기', from], ['신고·납부 현황과 기한 확인', from], ['장부와 증빙 파일 돌려받기', addDays(from, Math.ceil(n / 2))], ['공동인증서와 비밀번호 바꾸기', end], ['외부 서비스의 위임 해지(홈택스, 4대보험, 은행)', end], ['우리 시스템 계정 끄기 확인', end]], due = d => d < today() ? today() : d;
    if (s.all('task', t => t.agent === r.id && !['완료', '보류'].includes(t.status)).length) fail('진행 중인 인수인계 업무가 있습니다'); for (const [name, d] of L) s.ins('task', { name: `${r.name} 인수인계: ${name}`, assignee: who, due: due(d), priority: '보통', agent: r.id }, '대기'); return { msg: `인수인계 업무 ${L.length}건을 만들었습니다` };
  },
});
Object.assign(FREE, { orgMove: ['hr', 2], orgAlone: ['hr', 2], myTel: ['portal', 1], scoreSave: ['work', 3], permSign: ['system', 3] });

export const quarter = d => `${d.slice(0, 4)}년 ${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}분기`;
export const people2 = s => s.db.prepare('SELECT id,name,email,role,perms,emp FROM users WHERE company=? AND active=1').all(s.co).map(u => ({ ...u, perms: JSON.parse(u.perms) }));
// Closing a link with an outside office also turns off the account it used, but never a full administrator's.
export function agentEnd(s, r) { const u = r.email && s.db.prepare("SELECT id,name FROM users WHERE company=? AND email=? AND active=1 AND role<>'admin'").get(s.co, r.email.toLowerCase().trim()); if (u) { s.db.prepare('UPDATE users SET active=0 WHERE id=?').run(u.id); s.db.prepare('DELETE FROM sessions WHERE user=?').run(u.id); s.audit('system', '대행 계정 끔', u.name, r.name); } return { ended: today() }; }

export function weekly(s) {
  const t = today(), a = addDays(t, -7), z = addDays(t, -1), L = plSum(s, a, z), P = plSum(s, addDays(a, -7), addDays(z, -7)), n = v => won(v).toLocaleString('ko-KR') + '원', got = sumBy(s.all('receipt', r => r.status !== '취소' && r.date >= a && r.date <= z), r => r.amount), ar = sumBy(Object.values(partnerBal(s, '108')), v => Math.max(0, v)), docs = s.all('doc', d => d.status === '진행중').length, late = s.all('task', x => !['완료', '보류'].includes(x.status) && x.due && x.due < t).length;
  return [`기간 ${a} ~ ${z}`, `매출 ${n(L.sales)}${P.sales ? ` (앞 주 ${n(P.sales)})` : ''}`, `영업이익 ${n(L.op)}`, `입금 ${n(got)}`, `받을 돈 ${n(ar)}`, `결재 대기 ${docs}건`, `지연 업무 ${late}건`];
}
export function dailyWork(s) {
  const t = today(), how = s.policy('dashboard', 'weekly');
  if (how !== '보내지 않음' && new Date(t).getUTCDay() === 1) {
    let to; try { to = people(s, s.policy('dashboard', 'weeklyTo')); } catch { to = []; } const U = people2(s).filter(u => u.emp && (to.length ? to.includes(u.emp) : u.role === 'admin')), L = U.length ? weekly(s) : [];
    for (const u of U) { notify(s, u.emp, `지난주 경영 리포트: ${L.slice(1, 5).join(', ')}`, 'dashboard/r:ceo'); if (how === '알림과 메일') s.db.mailOut?.(s, u.email, `주간 경영 리포트 ${L[0]}`, L.join('\n')); }
  }
  for (const r of s.all('agent', r => r.status === '연결' && r.end)) { if (r.end < t) { s.upd(r.id, agentEnd(s, r), '해지'); roleNotify(s, 'system', `${r.name} 대행 연결이 종료 예정일이 지나 끊겼습니다`, 'system/e:agent'); } else if (r.end === addDays(t, r.handover || 14)) roleNotify(s, 'system', `${r.name} 대행이 ${r.end}에 끝납니다. 인수인계 점검표를 만드세요`, 'system/e:agent'); }
  if (s.policy('system', 'permSign') && [1, 4, 7, 10].includes(+t.slice(5, 7)) && +t.slice(8) <= 7) { const q = quarter(t), mark = s.all('jobmark')[0]; if (mark && mark.perm !== q) { s.upd(mark.id, { perm: q }); if (people2(s).length > 1) roleNotify(s, 'system', `${q}입니다. 누가 무엇을 볼 수 있는지 확인하고 서명하세요`, 'system/r:permReview'); } }
  const old = addMonths(t, -3); for (const r of s.all('uxday', r => r.date < old)) s.del(r.id);
}
