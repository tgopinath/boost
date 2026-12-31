// Rules + client tests for clubs, roles, weekly points and the club ranking.
// Run: cd firebase && npm run test:rules   (emulators for auth + firestore, project demo-boost)
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { F, admin, as, clearAll, denied, env, player, social, week } from './helpers.mjs';

const { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, increment, serverTimestamp, Timestamp, collection, getDocs } = F;

before(async () => { await env(); });
after(async () => { await (await env()).cleanup(); });
beforeEach(async () => { await clearAll(); });

async function founded(name = 'Night Owls') {
  const owner = as(await player('Ana'));
  const club = await social.createClub({ name, emblem: '🦉', myName: 'Ana' });
  return { owner, club };
}
async function joined(club, name) {
  const p = as(await player(name));
  await social.joinClub(club.code, name);
  return p;
}
const backdate = (club, uid) => admin((db) => updateDoc(doc(db, 'boost_clubs', club.id, 'members', uid), { at: Timestamp.fromMillis(Date.now() - 60000) }));

test('found a club: owner, join code and member doc in one batch', async () => {
  const { owner, club } = await founded();
  assert.match(club.code, /^[A-HJ-NP-Z2-9]{6}$/);
  const c = (await getDoc(doc(owner.db, 'boost_clubs', club.id))).data();
  assert.equal(c.owner, owner.uid);
  assert.equal(c.members, 1);
  const me = (await getDoc(doc(owner.db, 'boost_clubs', club.id, 'members', owner.uid))).data();
  assert.equal(me.role, 'owner');
});

test('a club without its code doc or owner member is refused', async () => {
  const p = await player();
  const ref = doc(collection(p.db, 'boost_clubs'));
  await denied(setDoc(ref, { name: 'Lone', emblem: '🦉', code: 'ABCDEF', owner: p.uid, members: 1, createdAt: serverTimestamp() }));
  const b = writeBatch(p.db);
  b.set(ref, { name: 'Lone', emblem: '🦉', code: 'ABCDEF', owner: p.uid, members: 5, createdAt: serverTimestamp() });
  b.set(doc(p.db, 'boost_clubCodes', 'ABCDEF'), { club: ref.id });
  b.set(doc(p.db, 'boost_clubs', ref.id, 'members', p.uid), { name: 'X', role: 'owner', joinedAt: serverTimestamp(), code: 'ABCDEF', wk: 0, pts: 0, at: serverTimestamp(), react: '' });
  await denied(b.commit()); // members must start at 1
});

test('club names are letters, numbers and spaces only (no free text)', async () => {
  as(await player());
  await assert.rejects(social.createClub({ name: 'hi <script>', emblem: '🦉', myName: 'A' }), /letters, numbers/);
});

test('join by code; the member count moves with the member doc', async () => {
  const { owner, club } = await founded();
  const bo = await joined(club, 'Bo');
  const c = (await getDoc(doc(owner.db, 'boost_clubs', club.id))).data();
  assert.equal(c.members, 2);
  const list = await getDocs(collection(bo.db, 'boost_clubs', club.id, 'members'));
  assert.equal(list.size, 2);
});

test('only members can read a club and its member list', async () => {
  const { owner, club } = await founded();
  const stranger = await player('Stranger');
  await denied(getDoc(doc(stranger.db, 'boost_clubs', club.id)));
  await denied(getDocs(collection(stranger.db, 'boost_clubs', club.id, 'members')));
  await denied(getDoc(doc(stranger.db, 'boost_clubs', club.id, 'members', owner.uid)));
  await denied(getDocs(collection(stranger.db, 'boost_clubs'))); // no listing clubs
  // The join code only reveals the club id.
  assert.equal((await getDoc(doc(stranger.db, 'boost_clubCodes', club.code))).data().club, club.id);
});

test('joining without the right code, or without moving the count, is refused', async () => {
  const { club } = await founded();
  const p = await player('Cy');
  const me = doc(p.db, 'boost_clubs', club.id, 'members', p.uid);
  const data = { name: 'Cy', role: 'member', joinedAt: serverTimestamp(), code: club.code, wk: 0, pts: 0, at: serverTimestamp(), react: '' };
  await denied(setDoc(me, data)); // count not moved
  let b = writeBatch(p.db);
  b.set(me, { ...data, code: 'ZZZZZZ' });
  b.update(doc(p.db, 'boost_clubs', club.id), { members: increment(1), lastIn: p.uid });
  await denied(b.commit()); // wrong code
  b = writeBatch(p.db);
  b.set(me, { ...data, role: 'admin' });
  b.update(doc(p.db, 'boost_clubs', club.id), { members: increment(1), lastIn: p.uid });
  await denied(b.commit()); // can't join as admin
  b = writeBatch(p.db);
  b.set(me, { ...data, pts: 500 });
  b.update(doc(p.db, 'boost_clubs', club.id), { members: increment(1), lastIn: p.uid });
  await denied(b.commit()); // can't bring points
});

test('a club holds at most 30 members', async () => {
  const { club } = await founded();
  await admin((db) => updateDoc(doc(db, 'boost_clubs', club.id), { members: 30 }));
  as(await player('Late'));
  await assert.rejects(social.joinClub(club.code, 'Late'), /full/);
});

test('the count cannot be lowered without someone leaving', async () => {
  const { owner, club } = await founded();
  await joined(club, 'Bo');
  await denied(updateDoc(doc(owner.db, 'boost_clubs', club.id), { members: increment(-1), lastOut: owner.uid }));
  await denied(updateDoc(doc(owner.db, 'boost_clubs', club.id), { members: 1 }));
});

test('roles: owner promotes, admin removes members, members remove nobody', async () => {
  const { owner, club } = await founded();
  const bo = await joined(club, 'Bo');
  const cy = await joined(club, 'Cy');
  const di = await joined(club, 'Di');
  // A member can't make themselves admin or remove anyone.
  await denied(updateDoc(doc(bo.db, 'boost_clubs', club.id, 'members', bo.uid), { role: 'admin' }));
  as(cy); await denied(social.removeMember(club.id, di.uid));
  // Owner makes Bo an admin; Bo removes Di (a member) but not the owner.
  as(owner); await social.setRole(club.id, bo.uid, 'admin');
  as(bo); await social.removeMember(club.id, di.uid);
  await denied(social.removeMember(club.id, owner.uid));
  // An admin can't promote.
  await denied(social.setRole(club.id, cy.uid, 'admin'));
  // The owner removes the admin.
  as(owner); await social.removeMember(club.id, bo.uid);
  const c = (await getDoc(doc(owner.db, 'boost_clubs', club.id))).data();
  assert.equal(c.members, 2);
  // Nobody can make someone else owner except through a handover.
  await denied(updateDoc(doc(owner.db, 'boost_clubs', club.id, 'members', cy.uid), { role: 'owner' }));
});

test('leaving: members leave; the owner hands over first, then leaves', async () => {
  const { owner, club } = await founded();
  const bo = await joined(club, 'Bo');
  as(owner);
  await assert.rejects(social.leaveClub(club.id), /Hand the club/);
  await denied(deleteDoc(doc(owner.db, 'boost_clubs', club.id, 'members', owner.uid)));
  await social.transferClub(club.id, bo.uid);
  let c = (await getDoc(doc(bo.db, 'boost_clubs', club.id))).data();
  assert.equal(c.owner, bo.uid);
  assert.equal((await getDoc(doc(bo.db, 'boost_clubs', club.id, 'members', owner.uid))).data().role, 'admin');
  await social.leaveClub(club.id);
  c = (await getDoc(doc(bo.db, 'boost_clubs', club.id))).data();
  assert.equal(c.members, 1);
  // Alone, the new owner closes the club; the code goes too.
  as(bo); await social.leaveClub(club.id);
  await admin(async (db) => {
    assert.equal((await getDoc(doc(db, 'boost_clubs', club.id))).exists(), false);
    assert.equal((await getDoc(doc(db, 'boost_clubCodes', club.code))).exists(), false);
  });
});

test('a non-owner cannot take the club', async () => {
  const { club } = await founded();
  const bo = await joined(club, 'Bo');
  const b = writeBatch(bo.db);
  b.update(doc(bo.db, 'boost_clubs', club.id), { owner: bo.uid });
  await denied(b.commit());
});

test('fixed reactions only', async () => {
  const { owner, club } = await founded();
  as(owner);
  await social.setReaction(club.id, '🔥');
  await denied(updateDoc(doc(owner.db, 'boost_clubs', club.id, 'members', owner.uid), { react: 'hello everyone' }));
  await assert.rejects(social.setReaction(club.id, 'hey'), /reactions/);
});

test('weekly points: member and club board move together', async () => {
  const { owner, club } = await founded();
  const bo = await joined(club, 'Bo');
  await backdate(club, owner.uid); await backdate(club, bo.uid);
  as(owner); await social.addClubPoints(club.id, 20);
  as(bo); await social.addClubPoints(club.id, 10);
  const board = (await getDoc(doc(bo.db, 'boost_clubWeeks', String(week()), 'clubs', club.id))).data();
  assert.equal(board.pts, 30);
  assert.equal(board.name, 'Night Owls');
  const me = (await getDoc(doc(bo.db, 'boost_clubs', club.id, 'members', bo.uid))).data();
  assert.equal(me.pts, 10); assert.equal(me.wk, week());
});

test('weekly points: capped, rate limited and never alone', async () => {
  const { owner, club } = await founded();
  await backdate(club, owner.uid);
  const me = doc(owner.db, 'boost_clubs', club.id, 'members', owner.uid);
  const board = doc(owner.db, 'boost_clubWeeks', String(week()), 'clubs', club.id);
  // More than 40 at once.
  as(owner);
  let b = writeBatch(owner.db);
  b.update(me, { wk: week(), pts: 41, at: serverTimestamp() });
  b.set(board, { name: 'Night Owls', emblem: '🦉', pts: 41 });
  await denied(b.commit());
  // Member points without the board, or the board without the member.
  await denied(updateDoc(me, { wk: week(), pts: 10, at: serverTimestamp() }));
  await denied(setDoc(board, { name: 'Night Owls', emblem: '🦉', pts: 10 }));
  // Board up by more than the member.
  b = writeBatch(owner.db);
  b.update(me, { wk: week(), pts: 10, at: serverTimestamp() });
  b.set(board, { name: 'Night Owls', emblem: '🦉', pts: 99 });
  await denied(b.commit());
  // A real one, then another straight away (15 s gap).
  await social.addClubPoints(club.id, 10);
  await denied(social.addClubPoints(club.id, 10));
  // A stranger can't write the board.
  const s = await player();
  await denied(setDoc(doc(s.db, 'boost_clubWeeks', String(week()), 'clubs', club.id), { name: 'Night Owls', emblem: '🦉', pts: 999 }));
});

test('club ranking: everyone signed in reads this week, highest first', async () => {
  const a = await founded('Alpha');
  await backdate(a.club, a.owner.uid);
  as(a.owner); await social.addClubPoints(a.club.id, 15);
  const b = await founded('Bravo');
  await backdate(b.club, b.owner.uid);
  as(b.owner); await social.addClubPoints(b.club.id, 30);
  as(await player('Viewer'));
  const rank = await social.clubRanking();
  assert.deepEqual(rank.map((r) => [r.name, r.pts, r.rank]), [['Bravo', 30, 1], ['Alpha', 15, 2]]);
});

test('queued wins become club points (spaced 15 s apart)', { timeout: 40000 }, async () => {
  const { owner, club } = await founded();
  await backdate(club, owner.uid);
  as(owner);
  social.queueClubPoints(10);
  social.queueClubPoints(20);
  await social.flushClubPoints();
  for (let i = 0; i < 250 && (localStorage.getItem('boost.v1.clubPending') ?? '0') !== '0'; i++) await new Promise((r) => setTimeout(r, 100));
  const me = (await getDoc(doc(owner.db, 'boost_clubs', club.id, 'members', owner.uid))).data();
  assert.equal(me.pts, 30);
});
