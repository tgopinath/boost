// Gifts in the wallet (claimed gifts pay once; gifted items are owned but never "spent"),
// plus the pure helpers of src/social.js. The Firestore side is tested in firebase/tests.
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const P = await import('../src/progress.js');
const S = await import('../src/social.js');

test('a coin gift pays once per gift id', () => {
  P._reset({ wallet: { earned: 10, spent: 0, owned: [] } });
  assert.deepEqual(P.receiveGift('a_b_1', { kind: 'coins', amount: 25 }), { coins: 25, item: null });
  assert.equal(P.receiveGift('a_b_1', { kind: 'coins', amount: 25 }), null);
  assert.equal(P.coinBalance(), 35);
});

test('a coin gift is capped (a tampered gift cannot mint big sums)', () => {
  P._reset({});
  P.receiveGift('x', { kind: 'coins', amount: 1e9 });
  assert.equal(P.coinBalance(), 100);
});

test('a gifted item is owned and wearable, and costs nothing', () => {
  P._reset({ wallet: { earned: 60, spent: 0, owned: [] } });
  assert.deepEqual(P.receiveGift('g1', { kind: 'item', item: 'back-ember' }), { coins: 0, item: 'back-ember' });
  assert.equal(P.isOwned('back-ember'), true);
  assert.equal(P.coinBalance(), 60);
  assert.equal(P.equipItem('back-ember'), true);
  assert.equal(P.buyItem('back-ember').reason, 'owned');
  // Saved and loaded again: still not counted as spent.
  P._reset(JSON.parse(JSON.stringify(P.getProgress())));
  assert.equal(P.coinBalance(), 60);
  assert.equal(P.getEquipped().back, 'back-ember');
});

test('an item you already have pays a few coins instead', () => {
  P._reset({ wallet: { earned: 100, spent: 50, owned: ['frame-silver'] } });
  assert.deepEqual(P.receiveGift('g2', { kind: 'item', item: 'frame-silver' }), { coins: P.GIFT_DUPLICATE_COINS, item: null });
});

test('merging account copies keeps gifts and claimed ids', () => {
  P._reset({ wallet: { earned: 0, spent: 0, owned: [], gifts: ['back-lagoon'], claimed: ['g1'] } });
  P.mergeProgress({ wallet: { earned: 25, spent: 0, owned: [], gifts: ['table-emerald'], claimed: ['g2'] } });
  const w = P.getProgress().wallet;
  assert.deepEqual(w.gifts.sort(), ['back-lagoon', 'table-emerald']);
  assert.deepEqual(w.claimed.sort(), ['g1', 'g2']);
  assert.equal(P.receiveGift('g2', { kind: 'coins', amount: 25 }), null); // already paid on the other device
  assert.equal(P.coinBalance(), 25);
});

test('day and week numbers match the rules (UTC days, Monday weeks)', () => {
  assert.equal(S.dayNo(Date.UTC(1970, 0, 2)), 1);
  const mon = Date.UTC(2026, 11, 28); // a Monday
  assert.equal(S.weekNo(mon), S.weekNo(mon + 6 * 86400000 + 86399999));
  assert.equal(S.weekNo(mon) - 1, S.weekNo(mon - 1));
});

test('club codes and names', () => {
  assert.equal(S.normalizeClubCode(' ab-c2 34x'), 'ABC234');
  assert.equal(S.isClubCode('ABC234'), true);
  assert.equal(S.isClubCode('ABC1O4'), false); // no 1 or O
  assert.equal(S.validClubName('Night Owls'), true);
  assert.equal(S.validClubName('x'), false);
  assert.equal(S.validClubName('hi <b>'), false);
  assert.equal(S.giftId('a', 'b', 7), 'a_b_7');
});

test('members sort by role, then this week\'s points', () => {
  const wk = S.weekNo();
  const list = S.sortMembers([
    { uid: '1', name: 'Zed', role: 'member', wk, pts: 50 },
    { uid: '2', name: 'Amy', role: 'member', wk: wk - 1, pts: 99 },
    { uid: '3', name: 'Bo', role: 'admin', wk, pts: 0 },
    { uid: '4', name: 'Cy', role: 'owner', wk, pts: 0 },
  ], wk);
  assert.deepEqual(list.map((m) => m.name), ['Cy', 'Bo', 'Zed', 'Amy']);
  assert.equal(S.weekPoints(list[3], wk), 0); // last week's points don't count
});
