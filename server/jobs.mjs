import { Store, today, addDays } from './db.mjs'; import { CMD, submitDue, notify, fire, policyJobs, overdue, briefing } from './domain.mjs'; import { seedDemo, MINWAGE } from './seed.mjs'; import { dailyPlus } from './plus.mjs'; import './plus2.mjs'; import { dailyHr } from './plus3.mjs'; import { dailyWork } from './plus4.mjs'; import { dailyMore } from './plus5.mjs'; import { post, isClosed } from './ledger.mjs'; import { limits, blocked, logError } from './ops.mjs';

export const dueToday = (cycle, day, t) => { const w = new Date(t).getUTCDay() || 7, d = +t.slice(8), last = +addDays(addDays(t.slice(0, 8) + '01', 31).slice(0, 8) + '01', -1).slice(8); return cycle === '매일' ? w < 6 : cycle === '매주' ? w === (day || 1) : d === Math.min(day || 1, last); };
// Work that must happen without anyone pressing a button. Safe to run as often as you like.
export function daily(s) {
  const t = today(), mark = s.all('jobmark')[0]; if (mark?.date === t) return; mark ? s.upd(mark.id, { date: t }) : s.ins('jobmark', { date: t });
  for (const r of s.all('repeat', r => r.status === '사용' && r.last !== t && dueToday(r.cycle, r.day, t))) CMD.repeatRun(s, r);
  for (const r of s.all('recurring', r => r.status === '사용' && r.last !== t.slice(0, 7) && +t.slice(8) >= Math.min(r.day, 28))) if (!isClosed(s, t)) CMD.recurRun(s, r);
  const late = s.all('task', x => x.due === addDays(t, -1) && !['완료', '보류'].includes(x.status));
  for (const k of s.all('taskrule', k => k.status === '사용' && k.when === '마감 지연')) for (const x of late) k.then === '후속 업무 생성' ? s.ins('task', { name: k.value || `${x.name} 지연 확인`, assignee: x.assignee, reporter: x.reporter, project: x.project, due: t, priority: '높음' }, '대기') : notify(s, k.then === '지시자 알림' ? x.reporter : x.assignee, `마감 지난 업무: ${x.name}`, 'work/e:task?assignee=me');
  const ym = t.slice(0, 7), start = +t.slice(8) <= 7;
  for (const k of s.all('taskrule', k => k.status === '사용' && k.last !== ym && start && (k.when === '매월 초' || k.when === '분기 초' && +ym.slice(5) % 3 === 1))) { fire(s, k.when, null, ym, [k]); s.upd(k.id, { last: ym }); }
  if (s.all('taskrule', k => k.status === '사용' && k.when === '미수금 연체').length) for (const id of Object.keys(overdue(s, s.policy('work', 'arDays')))) fire(s, '미수금 연체', null, s.get(id)?.name);
  for (const [year, hourly] of MINWAGE) if (year > Math.max(0, ...s.all('minwage').map(w => w.year))) s.ins('minwage', { year, hourly, name: '고용노동부 고시' });
  policyJobs(s); dailyPlus(s); dailyHr(s); dailyWork(s); dailyMore(s);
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
    const s = new Store(db, co.id); s.tx(() => { daily(s); submitDue(s); briefing(s); });
  } catch (e) { logError(db, e, { job: 'daily', co: co.id }); }
}
