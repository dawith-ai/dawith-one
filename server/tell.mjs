// Requests between people: whoever decides hears that one came in, and whoever asked hears the answer.
// type: [state that waits for somebody, level that decides, what to call one, the asker's own page]
const ASK = {
  leave: ['신청', 2, r => `${r.kind} ${r.from}${r.to === r.from ? '' : '~' + r.to}`, 'portal/r:myLeave'], attfix: ['대기', 2, r => r.date, 'portal/p:myattend'], compday: ['신청', 2, r => `${r.date} ${r.days}일`, 'portal/e:compday?employee=me'],
  cert: ['신청', 2, r => r.kind, 'portal/e:cert?employee=me'], profilereq: ['대기', 2, () => '인사카드', 'portal/p:mycard'], seal: ['신청', 2], welfare: ['신청', 2], transfer: ['대기', 3], outreq: ['승인대기', 2], inreq: ['승인대기', 2], preq: ['제출', 2], ticket: ['접수', 3],
};
// `was` is the record before the change, undefined for a new one.
export function tell(c, d, was, id) {
  const s = c.s, r = s.get(id); if (!r) return; const U = s.db.prepare('SELECT id,name,emp,role,perms FROM users WHERE company=? AND active=1').all(s.co), lvl = (u, m) => u.role === 'admin' ? 3 : JSON.parse(u.perms)[m] || 0;
  const to = (L, text, link) => { for (const u of new Set(L)) if (u && u.id !== c.user.id) s.ins('notif', { user: u.id, text, link, at: new Date().toISOString() }, '새'); }, of = emp => emp && U.find(u => u.emp === emp), page = `${d.module}/e:${d.key}?open=${id}`, a = ASK[d.key], moved = was?.status !== r.status;
  if (a) {
    const [wait, need, title = r => r.name || r.no, mine] = a, asker = d.own ? of(r[d.own]) : U.find(u => u.id === r._by), who = d.own ? s.get(r[d.own])?.name : asker?.name;
    if (moved && r.status === wait) to(U.filter(u => u !== asker && lvl(u, d.module) >= need), `${d.label} 요청: ${[who, title(r)].filter(Boolean).join(' ')}`.replace(/(신청|요청) 요청/, '$1'), page);
    else if (moved && was) to([asker], `${d.label} ${r.status}: ${title(r)}`, mine || page);
    if (d.key === 'ticket' && was && r.answer && r.answer !== was.answer) to([asker], `문의에 답변이 달렸습니다: ${r.name}`, page);
  }
  if (d.key === 'notice' && r.must && !was?.must) to(U, `필독 공지: ${r.name}`, page);
  if (d.key === 'contract' && moved && r.status === '서명요청') to([of(r.employee)], `서명할 계약서가 있습니다: ${r.name || d.label}`, 'portal/e:contract?employee=me');
  // Visitors and parcels: the person concerned often cannot open that page, so the notice says it all.
  const ga = u => u && lvl(u, 'ga') ? page : 'portal/p:home', host = of(r.host), one = of(r.user);
  if (d.key === 'visit' && (!was || moved && r.status === '입실')) to([host], `${was ? '손님이 도착했습니다' : '방문 예정'}: ${r.name}${r.company ? ` (${r.company})` : ''}${was ? '' : ' ' + r.date}`, ga(host));
  if (d.key === 'parcel' && r.kind === '수신' && r.status === '접수' && r.user !== was?.user) to([one], `${r.mail || '택배·우편'} 도착: ${r.name}`, ga(one));
}
