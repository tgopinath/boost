// Rules + client tests for gifts and friends.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { F, admin, as, clearAll, day, denied, env, player, social, progress } from './helpers.mjs';

const { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, getDocs, collection, query, where } = F;

before(async () => { await env(); });
after(async () => { await (await env()).cleanup(); });
beforeEach(async () => { await clearAll(); });

async function clubOf(...names) {
  const [first, ...rest] = names;
  const owner = as(await player(first));
  const club = await social.createClub({ name: 'Gift Club', emblem: '🎲', myName: first });
  const people = [owner];
  for (const n of rest) { const p = as(await player(n)); await social.joinClub(club.code, n); people.push(p); }
  return { club, people };
}
const giftDoc = (p, from, to, d = day()) => doc(p.db, 'boost_gifts', social.giftId(from, to, d));
/** A raw gift + log batch, for testing what the rules refuse. */
function rawGift(p, to, over = {}, log = {}) {
  const d = over.day ?? day();
  const id = over.id ?? social.giftId(p.uid, to, d);
  const b = writeBatch(p.db);
  const g = { from: p.uid, to, fromName: 'Ana', day: d, kind: 'coins', amount: 25, via: 'club', sentAt: serverTimestamp(), claimed: false, ...over };
  delete g.id;
  for (const k of Object.keys(g)) if (g[k] === undefined) delete g[k];
  b.set(doc(p.db, 'boost_gifts', id), g);
  b.set(doc(p.db, 'boost_giftLog', p.uid), { day: d, n: 1, last: id, ...log });
  return b.commit();
}

test('a club-mate sends a gift; only the recipient claims it, once', async () => {
  const { club, people: [ana, bo, cy] } = await clubOf('Ana', 'Bo', 'Cy');
  as(ana);
  await social.sendGift({ to: bo.uid, via: 'club', club: club.id, gift: { kind: 'coins' }, myName: 'Ana' });
  // Ana can see what she sent; Cy can't see it at all.
  assert.equal((await getDoc(giftDoc(ana, ana.uid, bo.uid))).data().amount, 25);
  await denied(getDoc(giftDoc(cy, ana.uid, bo.uid)));
  await denied(getDocs(query(collection(cy.db, 'boost_gifts'), where('to', '==', bo.uid))));
  // Ana and Cy can't claim it.
  await denied(updateDoc(giftDoc(ana, ana.uid, bo.uid), { claimed: true, claimedAt: serverTimestamp() }));
  await denied(updateDoc(giftDoc(cy, ana.uid, bo.uid), { claimed: true, claimedAt: serverTimestamp() }));
  // Bo sees it in the inbox and claims it with a thank-you reaction.
  as(bo);
  const inbox = await social.giftInbox();
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].fromName, 'Ana');
  const before = progress.coinBalance();
  const got = await social.claimGift(inbox[0], '🙌');
  assert.equal(got.coins, 25);
  assert.equal(progress.coinBalance(), before + 25);
  // Once only (rules), and the wallet pays a gift id once even if asked again.
  await denied(updateDoc(giftDoc(bo, ana.uid, bo.uid), { claimed: true, claimedAt: serverTimestamp() }));
  assert.equal(progress.receiveGift(inbox[0].id, inbox[0]), null);
  assert.equal((await social.giftInbox()).length, 0);
  // Ana sees the thanks.
  as(ana);
  assert.deepEqual((await social.giftThanks()).map((g) => g.thanks), ['🙌']);
});

test('an item gift becomes yours without costing coins', async () => {
  const { club, people: [ana, bo] } = await clubOf('Ana', 'Bo');
  as(ana);
  await social.sendGift({ to: bo.uid, via: 'club', club: club.id, gift: { kind: 'item', item: 'frame-silver' }, myName: 'Ana' });
  as(bo);
  const [g] = await social.giftInbox();
  const coins = progress.coinBalance();
  const got = await social.claimGift(g);
  assert.equal(got.item, 'frame-silver');
  assert.equal(progress.isOwned('frame-silver'), true);
  assert.equal(progress.coinBalance(), coins); // a gift isn't "spent"
  assert.equal(progress.equipItem('frame-silver'), true);
});

test('gifts only go to an existing member of a club you are in', async () => {
  const { club, people: [ana] } = await clubOf('Ana', 'Bo');
  const outsider = await player('Out');
  as(ana);
  await assert.rejects(social.sendGift({ to: outsider.uid, via: 'club', club: club.id, gift: { kind: 'coins' }, myName: 'Ana' }), /couldn't be sent/);
  await denied(rawGift(ana, 'nobody-at-all', { club: club.id }));
  // An outsider can't gift into the club either.
  await denied(rawGift(outsider, ana.uid, { club: club.id }));
});

test('gifts must come from the signed-in sender, today, with real content', async () => {
  const { club, people: [ana, bo, cy] } = await clubOf('Ana', 'Bo', 'Cy');
  // Pretending to be Cy.
  await denied(rawGift(ana, bo.uid, { club: club.id, from: cy.uid, id: social.giftId(cy.uid, bo.uid, day()) }));
  // Yesterday's or tomorrow's date.
  await denied(rawGift(ana, bo.uid, { club: club.id, day: day() - 1 }, { day: day() - 1 }));
  await denied(rawGift(ana, bo.uid, { club: club.id, day: day() + 1 }, { day: day() + 1 }));
  // Big coin amounts, unknown items, pricey items, already claimed.
  await denied(rawGift(ana, bo.uid, { club: club.id, amount: 1000 }));
  await denied(rawGift(ana, bo.uid, { club: club.id, kind: 'item', item: 'back-gold', amount: undefined }));
  await denied(rawGift(ana, bo.uid, { club: club.id, claimed: true }));
  // A gift without the day's log entry.
  await denied(setDoc(giftDoc(ana, ana.uid, bo.uid), { from: ana.uid, to: bo.uid, fromName: 'Ana', day: day(), kind: 'coins', amount: 25, via: 'club', club: club.id, sentAt: serverTimestamp(), claimed: false }));
  // Wrong id shape.
  await denied(rawGift(ana, bo.uid, { club: club.id, id: `${ana.uid}_${bo.uid}_x` }));
  // The real thing works.
  await rawGift(ana, bo.uid, { club: club.id });
});

test('one gift per person per day, and at most 5 a day', async () => {
  const names = ['Ana', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6'];
  const { club, people } = await clubOf(...names);
  const [ana, ...rest] = people;
  as(ana);
  const send = (p) => social.sendGift({ to: p.uid, via: 'club', club: club.id, gift: { kind: 'coins' }, myName: 'Ana' });
  await send(rest[0]);
  await assert.rejects(send(rest[0]), /already sent/);
  for (const p of rest.slice(1, 5)) await send(p);
  const today = await social.giftsSentToday();
  assert.equal(today.count, 5); assert.equal(today.left, 0);
  await assert.rejects(send(rest[5]), /all 5 gifts/);
  // Going around the client: a 6th gift with a log that says n = 6, or that lies (n = 1).
  await denied(rawGift(ana, rest[5].uid, { club: club.id }, { n: 6 }));
  await denied(rawGift(ana, rest[5].uid, { club: club.id }, { n: 1 }));
  // The log can't be reset or rolled back by hand.
  await denied(setDoc(doc(ana.db, 'boost_giftLog', ana.uid), { day: day(), n: 0, last: 'x' }));
  await denied(deleteDoc(doc(ana.db, 'boost_giftLog', ana.uid)));
  // Tomorrow the count starts again (simulated by moving the log back a day).
  await admin((db) => updateDoc(doc(db, 'boost_giftLog', ana.uid), { day: day() - 1 }));
  await send(rest[5]);
});

test('claims: no changing the gift, no fake reactions, nothing after 7 days', async () => {
  const { club, people: [ana, bo] } = await clubOf('Ana', 'Bo');
  as(ana);
  await social.sendGift({ to: bo.uid, via: 'club', club: club.id, gift: { kind: 'coins' }, myName: 'Ana' });
  const ref = giftDoc(bo, ana.uid, bo.uid);
  await denied(updateDoc(ref, { claimed: true, claimedAt: serverTimestamp(), amount: 100 }));
  await denied(updateDoc(ref, { claimed: true, claimedAt: serverTimestamp(), thanks: 'thanks a lot!' }));
  await denied(deleteDoc(ref)); // not before it's claimed
  await admin((db) => updateDoc(doc(db, 'boost_gifts', social.giftId(ana.uid, bo.uid, day())), { day: day() - 8 }));
  await denied(updateDoc(ref, { claimed: true, claimedAt: serverTimestamp() }));
});

test('the recipient may clear a claimed gift; the sender may not', async () => {
  const { club, people: [ana, bo] } = await clubOf('Ana', 'Bo');
  as(ana);
  await social.sendGift({ to: bo.uid, via: 'club', club: club.id, gift: { kind: 'coins' }, myName: 'Ana' });
  as(bo);
  const [g] = await social.giftInbox();
  await social.claimGift(g);
  await denied(deleteDoc(giftDoc(ana, ana.uid, bo.uid)));
  await deleteDoc(giftDoc(bo, ana.uid, bo.uid));
});

/* ------------------------------------------------------------------ friends */

async function room(code, ...people) {
  await admin(async (db) => {
    await setDoc(doc(db, 'boostRooms', code), { code, hostUid: people[0].uid, status: 'over' });
    for (const p of people) await setDoc(doc(db, 'boostRooms', code, 'players', p.uid), { name: p.name });
  });
}

test('friends: only people in the same room; gifts need both sides', async () => {
  const ana = await player('Ana');
  const bo = await player('Bo');
  const cy = await player('Cy');
  await room('ABCDE', ana, bo);
  // Ana records Bo (same room); recording Cy (not in the room) is refused.
  as(ana);
  await social.recordFriends('ABCDE', [{ uid: bo.uid, name: 'Bo' }, { uid: ana.uid, name: 'Ana' }]);
  await denied(setDoc(doc(ana.db, 'boost_friends', ana.uid, 'list', cy.uid), { name: 'Cy', room: 'ABCDE', at: serverTimestamp() }));
  // Nobody writes someone else's list, or reads it.
  await denied(setDoc(doc(cy.db, 'boost_friends', bo.uid, 'list', cy.uid), { name: 'Cy', room: 'ABCDE', at: serverTimestamp() }));
  await denied(getDocs(collection(cy.db, 'boost_friends', ana.uid, 'list')));
  assert.deepEqual((await social.listFriends()).map((f) => f.name), ['Bo']);
  // Only Ana recorded so far: the gift waits for Bo's side.
  await assert.rejects(social.sendGift({ to: bo.uid, via: 'friend', gift: { kind: 'coins' }, myName: 'Ana' }), /played you online/);
  as(bo);
  await social.recordFriends('ABCDE', [{ uid: ana.uid, name: 'Ana' }]);
  as(ana);
  await social.sendGift({ to: bo.uid, via: 'friend', gift: { kind: 'coins' }, myName: 'Ana' });
  as(bo);
  const [g] = await social.giftInbox();
  assert.equal(g.via, 'friend');
  // A friend gift can't be sent to a non-friend by claiming "friend".
  as(ana);
  await assert.rejects(social.sendGift({ to: cy.uid, via: 'friend', gift: { kind: 'coins' }, myName: 'Ana' }), /played you online/);
});
