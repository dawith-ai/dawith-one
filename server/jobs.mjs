import { Store, Fail, today, addDays } from './db.mjs'; import { CMD, submitDue, notify, roleNotify, fire, policyJobs, overdue, briefing } from './domain.mjs'; import { seedDemo, MINWAGE } from './seed.mjs'; import { dailyPlus } from './plus.mjs'; import './plus2.mjs'; import { dailyHr } from './plus3.mjs'; import { dailyWork } from './plus4.mjs'; import { dailyMore } from './plus5.mjs'; import { post, isClosed } from './ledger.mjs'; import { limits, blocked, logError } from './ops.mjs';

export const dueToday = (cycle, day, t) => { const w = new Date(t).getUTCDay() || 7, d = +t.slice(8), last = +addDays(addDays(t.slice(0, 8) + '01', 31).slice(0, 8) + '01', -1).slice(8); return cycle === '매일' ? w < 6 : cycle === '매주' ? w === (day || 1) : d === Math.min(day || 1, last); };
const kday = at => new Date(Date.parse(at) + 324e5).toISOString().slice(0, 10);
// Work that must happen without anyone pressing a button. Safe to run as often as you like.
export function daily(s) {
  const t = today(), mark = s.all('jobmark')[0]; if (mark?.date === t) return; mark ? s.upd(mark.id, { date: t }) : s.ins('jobmark', { date: t });
  // Every piece stands alone: one record that cannot be processed must not stop the rest of the day.
  const run = (fn, no) => s.step(fn, e => { if (!(e instanceof Fail)) logError(s.db, e, { job: 'daily', co: s.co }); no?.(e instanceof Fail ? e.message : '처리하지 못했습니다'); });
  // Days since the last run, so what was due while the server was off is not lost.
  const days = [], first = addDays(t, -31); for (let d = mark && mark.date < t ? addDays(mark.date, 1) : t; d <= t; d = addDays(d, 1)) if (d >= first) days.push(d);
  const due = r => dueToday(r.cycle, r.day, t) || r.cycle !== '매일' && days.some(d => d > (r.last || '') && d >= kday(r._at) && dueToday(r.cycle, r.day, d));
  for (const r of s.all('repeat', r => r.status === '사용' && r.last !== t && due(r))) run(() => CMD.repeatRun(s, r));
  const ym = t.slice(0, 7), start = +t.slice(8) <= 7;
  const past = days[0].slice(0, 7); // the server may have been off over the end of a month
  if (past < ym) for (const r of s.all('recurring', r => r.status === '사용' && (r.last || '') < past && kday(r._at) <= days[0])) if (days.some(d => d.startsWith(past) && +d.slice(8) >= Math.min(r.day, 28)) && !isClosed(s, past + '-01')) run(() => CMD.recurRun(s, r, { month: past }));
  for (const r of s.all('recurring', r => r.status === '사용' && r.last !== ym && +t.slice(8) >= Math.min(r.day, 28))) if (!isClosed(s, t)) run(() => CMD.recurRun(s, r), why => { if (r.failed === ym) return; s.upd(r.id, { failed: ym }); roleNotify(s, 'accounting', `반복전표 "${r.name}"을(를) 만들지 못했습니다: ${why}`, 'accounting/e:recurring'); });
  const late = s.all('task', x => x.due && x.due < t && x.due >= addDays(days[0], -1) && !['완료', '보류'].includes(x.status));
  for (const k of s.all('taskrule', k => k.status === '사용' && k.when === '마감 지연')) for (const x of late) run(() => k.then === '후속 업무 생성' ? s.ins('task', { name: k.value || `${x.name} 지연 확인`, assignee: x.assignee, reporter: x.reporter, project: x.project, due: t, priority: '높음' }, '대기') : notify(s, k.then === '지시자 알림' ? x.reporter : x.assignee, `마감 지난 업무: ${x.name}`, 'work/e:task?assignee=me'));
  for (const k of s.all('taskrule', k => k.status === '사용' && k.last !== ym && start && (k.when === '매월 초' || k.when === '분기 초' && +ym.slice(5) % 3 === 1))) run(() => { fire(s, k.when, null, ym, [k]); s.upd(k.id, { last: ym }); });
  if (s.all('taskrule', k => k.status === '사용' && k.when === '미수금 연체').length) run(() => { for (const id of Object.keys(overdue(s, s.policy('work', 'arDays')))) fire(s, '미수금 연체', null, s.get(id)?.name); });
  for (const [year, hourly] of MINWAGE) if (year > Math.max(0, ...s.all('minwage').map(w => w.year))) s.ins('minwage', { year, hourly, name: '고용노동부 고시' });
  for (const f of [policyJobs, dailyPlus, dailyHr, dailyWork, dailyMore]) run(() => f(s, days));
  for (const n of s.all('notif', n => n.at < addDays(t, -60))) s.del(n.id);
}
const TABLES = ['records', 'seqs', 'audit', 'users'];
function resetDemo(db, co) {
  const s = new Store(db, co.id); s.tx(() => {
    db.prepare('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE company=?)').run(co.id); db.prepare('DELETE FROM chunks WHERE file IN (SELECT id FROM files WHERE company=?)').run(co.id);
    for (const t of ['files', 'pushes', ...TABLES]) db.prepare(`DELETE FROM ${t} WHERE company=?`).run(co.id); db.prepare('DELETE FROM companies WHERE id=?').run(co.id); db.cache?.clear(); seedDemo(db);
  });
}
export function tick(db) {
  for (const co of db.prepare('SELECT id,code,created FROM companies').all()) try {
    // The shared demo company starts fresh each day, but when someone used it (or weekly, to keep its dates current).
    if (co.code === '000000' && new Date(Date.parse(co.created) + 324e5).toISOString().slice(0, 10) < today()) { if (db.prepare('SELECT count(*) n FROM audit WHERE company=?').get(co.id).n > 3 || Date.now() - Date.parse(co.created) > 6048e5) { resetDemo(db, co); continue; } }
    if (blocked(limits(db, co.id))) continue; // a company that may only read gets no automatic entries either
    const s = new Store(db, co.id); const no = e => logError(db, e, { job: 'daily', co: co.id }); s.tx(() => { s.step(() => daily(s), no); s.step(() => submitDue(s), no); s.step(() => briefing(s), no); });
  } catch (e) { logError(db, e, { job: 'daily', co: co.id }); }
}
