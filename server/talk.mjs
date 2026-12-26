// Rooms after they were made: name, people, leaving, closing, pins, who is here and who is typing.
import { fail } from './db.mjs';
export function createTalk(db, { chan, push, here, mark }) {
  const users = co => db.prepare('SELECT id,name FROM users WHERE company=? AND active=1').all(co);
  const owner = x => x.owner || x._by, can = (c, x) => x.kind !== 'dm' && (c.user.role === 'admin' || owner(x) === c.user.id || !!x.members && !x.members.includes(owner(x)));
  const open = x => x.closed ? fail('보관한 채널입니다. 다시 열면 쓸 수 있습니다') : x;
  const api = {
    'POST chan/:id'(c, b, q, req, id) {
      const x = chan(c, id), s = c.s, me = c.user, U = users(s.co), name = i => U.find(u => u.id === i)?.name || '', note = text => s.ins('message', { channel: id, text, author: '알림', user: 'sys' }), boss = () => can(c, x) || fail('채널을 만든 사람이나 관리자만 할 수 있습니다', 403), room = () => x.kind === 'dm' ? fail('채널에서만 할 수 있습니다') : x;
      c.after = () => push(s.co, x.members && [...new Set([...x.members, ...s.get(id)?.members || []])], 'message', []);
      if (b.act === 'mute') { const p = s.all('chatpref', p => p.user === me.id)[0], mute = (p?.mute || []).filter(i => i !== id); if (b.on) mute.push(id); p ? s.upd(p.id, { mute }) : s.ins('chatpref', { user: me.id, mute }); c.after = undefined; return { msg: b.on ? '알림을 껐습니다. 나를 부른 글만 알립니다' : '알림을 켰습니다' }; }
      room();
      if (b.act === 'close') { boss(); s.upd(id, { closed: !!b.on }); note(`${me.name}님이 채널을 ${b.on ? '보관했습니다' : '다시 열었습니다'}`); c.log('messenger', b.on ? '채널 보관' : '채널 다시 열기', x.name); return { msg: b.on ? '채널을 보관했습니다. 지난 대화는 계속 볼 수 있습니다' : '채널을 다시 열었습니다' }; }
      open(x);
      if (b.act === 'edit') { boss(); const n = String(b.name || '').trim().slice(0, 60); if (!n) fail('채널 이름을 적으세요'); s.upd(id, { name: n, topic: String(b.topic || '').trim().slice(0, 200) }); if (n !== x.name) note(`${me.name}님이 채널 이름을 "${n}"(으)로 바꿨습니다`); return { msg: '채널 정보를 바꿨습니다' }; }
      if (!x.members) fail('모든 직원이 함께 보는 채널입니다. 사람을 따로 넣거나 뺄 수 없습니다');
      if (b.act === 'add') { const L = [...new Set([b.users].flat())].filter(i => name(i) && !x.members.includes(i)); if (!L.length) fail('추가할 사람을 고르세요'); s.upd(id, { members: [...x.members, ...L] }); note(`${me.name}님이 ${L.map(name).join(', ')}님을 추가했습니다`); for (const u of L) { mark({ ...c, user: { ...me, id: u } }, id); s.ins('notif', { user: u, text: `${me.name}님이 # ${x.name} 채널에 추가했습니다`, link: 'messenger/p:messenger?c=' + id, at: new Date().toISOString() }, '새'); } c.log('messenger', '채널에 사람 추가', x.name, L.map(name).join(', ')); return { msg: `${L.length}명을 추가했습니다` }; }
      const out = b.act === 'leave' ? me.id : b.act === 'kick' ? (boss(), String(b.user)) : fail('알 수 없는 처리입니다'); if (!x.members.includes(out)) fail('이 채널에 없는 사람입니다'); const left = x.members.filter(i => i !== out);
      note(b.act === 'leave' ? `${me.name}님이 나갔습니다` : `${me.name}님이 ${name(out) || '그만둔 직원'}님을 내보냈습니다`); s.upd(id, { members: left, ...(owner(x) === out && left.length ? { owner: left[0] } : {}), ...(left.length ? {} : { closed: true }) }); c.log('messenger', b.act === 'leave' ? '채널 나가기' : '채널에서 내보내기', x.name, name(out)); return { msg: b.act === 'leave' ? '채널에서 나왔습니다' : '내보냈습니다' };
    },
    'GET pins/:id'(c, b, q, req, id) { chan(c, id); return c.s.all('message', m => m.channel === id && m.pin && !m.deleted).reverse(); },
    'POST typing/:id'(c, b, q, req, id) { const x = chan(c, id); if (c.s.policy('messenger', 'presence')) push(c.s.co, (x.members || [...here(c.s.co)]).filter(u => u !== c.user.id), 'typing', { c: id, name: c.user.name, th: b.th ? String(b.th) : undefined }); return {}; },
  };
  return { api, can, open };
}
