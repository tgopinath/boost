// Guest → Google upgrade against the Auth emulator (a real Google popup can't run headless, so
// these use the emulator's fake Google credentials through the same linkWithCredential path the
// Android/iOS apps use). Progress sync goes through the live bt_players rule of the shared file.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { F, admin, as, clearAll, env, googleCred, player, social, account, progress } from './helpers.mjs';

const { doc, getDoc, setDoc, Timestamp } = F;

before(async () => { await env(); });
after(async () => { await (await env()).cleanup(); });
beforeEach(async () => { await clearAll(); account._resetAccount(); progress._reset(null); });

const saveOf = async (p, uid = p.uid) => {
  const d = (await getDoc(doc(p.db, 'bt_players', uid))).data();
  return { doc: d, blob: JSON.parse(d.games.boost.save) };
};

test('guest progress syncs to the account doc under the guest id', async () => {
  const g = as(await player('Guest'));
  progress.recordGame({ won: true, points: 20 });
  assert.equal(await account.syncNow(), true);
  const { doc: d, blob } = await saveOf(g);
  assert.equal(blob.v, 1);
  assert.equal(blob.p.wins, 1);
  assert.ok(blob.p.wallet.earned > 0);
  assert.equal(d.games.boost.plays >= 0, true);
});

test('upgrading a guest links Google: same id, club seat and progress kept', async () => {
  const owner = as(await player('Owner'));
  const club = await social.createClub({ name: 'Keepers', emblem: '🍀', myName: 'Owner' });
  const g = as(await player('Guest'));
  await social.joinClub(club.code, 'Guest');
  progress.recordGame({ won: true, points: 30 });
  const before = g.uid;
  const r = await account.signInWithGoogle({ credential: googleCred('g-link') });
  assert.equal(r, 'linked');
  assert.equal(g.auth.currentUser.uid, before);
  assert.equal(g.auth.currentUser.isAnonymous, false);
  assert.equal(account.getAccount().guest, false);
  assert.equal(account.loginChoice(), 'google');
  // Still a member (same uid) and the club still reads fine.
  assert.equal((await getDoc(doc(g.db, 'boost_clubs', club.id))).data().members, 2);
  const { blob, doc: d } = await saveOf(g);
  assert.equal(blob.p.wins, 1);
  assert.equal(blob.club.id, club.id);
  assert.equal(d.name, 'Google g-link');
  void owner;
});

test('the account doc keeps the other games\' data', async () => {
  const g = as(await player('Guest'));
  await admin((db) => setDoc(doc(db, 'bt_players', g.uid), {
    xp: 1200, coins: 40, got: ['2048:first'], seen: [], games: { 2048: { best: 4096, save: '{}', updatedAt: 1 } }, name: null, updatedAt: Timestamp.now(),
  }));
  progress.recordGame({ won: false });
  await account.syncNow();
  const { doc: d } = await saveOf(g);
  assert.equal(d.xp, 1200);
  assert.deepEqual(d.got, ['2048:first']);
  assert.equal(d.games['2048'].best, 4096);
  assert.ok(d.games.boost.save);
});

test('signing in to a Google account that already plays: switch, merge, carry the club', async () => {
  // Device 1: plays as a guest, links Google, earns 3 wins.
  const d1 = as(await player('Device1'));
  progress._reset({ xp: 900, games: 5, wins: 3, wallet: { earned: 300, spent: 50, owned: ['back-ember'] } });
  assert.equal(await account.signInWithGoogle({ credential: googleCred('same-person') }), 'linked');
  const accountUid = d1.uid;

  // Device 2: a different guest, in a club, with its own progress (1 win, a lot of coins).
  const owner = as(await player('Owner'));
  const club = await social.createClub({ name: 'Movers', emblem: '🚀', myName: 'Owner' });
  account._resetAccount();
  const d2 = as(await player('Device2'));
  progress._reset({ xp: 200, games: 9, wins: 1, wallet: { earned: 800, spent: 0, owned: [] } });
  await social.joinClub(club.code, 'Kim');
  const guestUid = d2.uid;

  const r = await account.signInWithGoogle({ credential: googleCred('same-person') });
  assert.equal(r, 'switched');
  assert.equal(d2.auth.currentUser.uid, accountUid);
  // Merged by max: nothing earned on either device is lost, nothing is counted twice.
  const p = progress.getProgress();
  assert.equal(p.xp, 900); assert.equal(p.games, 9); assert.equal(p.wins, 3);
  assert.equal(p.wallet.earned, 800); assert.ok(p.wallet.owned.includes('back-ember'));
  const { blob } = await saveOf(d2, accountUid);
  assert.equal(blob.p.xp, 900);
  // The guest's seat was freed and the account joined instead (still 2 members).
  as(owner);
  const members = (await F.getDocs(F.collection(owner.db, 'boost_clubs', club.id, 'members'))).docs.map((x) => x.id).sort();
  assert.deepEqual(members, [owner.uid, accountUid].sort());
  assert.ok(!members.includes(guestUid));
  assert.equal((await getDoc(doc(owner.db, 'boost_clubs', club.id))).data().members, 2);
  as(d2);
  assert.equal(social.myClubRef().id, club.id);
});

test('signing out starts a fresh guest; the Google account keeps its data', async () => {
  const g = as(await player('Guest'));
  await account.signInWithGoogle({ credential: googleCred('leaver') });
  const googleUid = g.uid;
  await account.signOutAccount();
  assert.notEqual(g.auth.currentUser.uid, googleUid);
  assert.equal(g.auth.currentUser.isAnonymous, true);
  assert.equal(account.getAccount().guest, true);
  assert.equal(account.loginChoice(), 'guest');
});

test('nobody reads or writes another player\'s account doc', async () => {
  const a = as(await player('A'));
  await account.syncNow();
  const b = await player('B');
  await assert.rejects(getDoc(doc(b.db, 'bt_players', a.uid)), /permission/i);
  await assert.rejects(setDoc(doc(b.db, 'bt_players', a.uid), { xp: 0, coins: 0, got: [], seen: [], games: {}, name: null, updatedAt: F.serverTimestamp() }), /permission/i);
});
