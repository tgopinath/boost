// Coins: earning, spending, never below zero, saving to the device and merging account copies.
import test from 'node:test';
import assert from 'node:assert/strict';

// A tiny localStorage so storage.js really saves (it runs before progress.js loads).
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
mem.set('boost.v1.progress', JSON.stringify({ xp: 0, wallet: { earned: 30, spent: 0, owned: [] } }));

const P = await import('../src/progress.js');
const { ITEMS, DEFAULTS, getItem, itemsFor, SLOTS } = await import('../src/cosmetics.js');
const saved = () => JSON.parse(mem.get('boost.v1.progress'));

test('a saved wallet loads on start', () => {
  assert.equal(P.coinBalance(), 30);
  assert.deepEqual(P.getEquipped(), DEFAULTS);
});

test('the catalog: one free default per slot, unique ids, cheap first buys', () => {
  assert.equal(new Set(ITEMS.map((i) => i.id)).size, ITEMS.length);
  for (const s of SLOTS) {
    assert.equal(itemsFor(s.id).filter((i) => i.price === 0).length, 1, s.id);
    assert.ok(itemsFor(s.id).some((i) => i.price > 0 && i.price <= 50), `${s.id} has a 50-coin item`);
  }
});

test('games, dailies, the login bonus and level-ups pay coins', () => {
  P._reset();
  const g = P.recordGame({ won: true, points: 20 });
  // 8 played + 20 BOOST, no level yet (52 XP).
  assert.equal(g.coins, P.COINS.played + P.COINS.win);
  assert.deepEqual(g.coinLines.map((l) => l.label), ['Game played', 'BOOST']);
  assert.equal(g.balance, 28);
  const loss = P.recordGame();
  assert.equal(loss.coins, P.COINS.played);
  assert.equal(P.recordGame({ draw: true }).coins, P.COINS.played + P.COINS.draw);
  // 75 XP so far. Login: 10 coins on day 1, +5 a day, 40 from day 7.
  const b1 = P.claimDailyBonus('2026-12-01');
  assert.equal(b1.coins, 10);
  assert.equal(P.claimDailyBonus('2026-12-01'), null);
  // Day 2: 15 coins, and its 30 XP reaches level 2 (125 XP): +40.
  assert.equal(P.claimDailyBonus('2026-12-02').coins, 15 + 40);
  assert.equal(P.dailyCoinsFor(7), 40);
  assert.equal(P.dailyCoinsFor(30), 40);
  // Daily challenge: 10 for finishing, 30 for the first win, nothing for repeats.
  const d1 = P.recordDaily('2026-12-10', { won: false, rounds: 20 });
  assert.equal(d1.coins, P.COINS.dailyDone);
  assert.deepEqual(d1.coinLines.map((l) => l.label), ['Daily challenge']);
  assert.equal(P.recordDaily('2026-12-10', { won: false, rounds: 20 }).coins, 0);
  assert.equal(P.recordDaily('2026-12-10', { won: true, rounds: 9 }).coins, P.COINS.dailyWin);
  assert.equal(P.recordDaily('2026-12-10', { won: true, rounds: 7 }).coins, 0);
  assert.equal(P.coinBalance(), 28 + 8 + 11 + 10 + 55 + 10 + 30);
});

test('level-ups pay 20 × each level reached', () => {
  P._reset();
  assert.equal(P.levelUpCoins(1, 2), 40);
  assert.equal(P.levelUpCoins(1, 3), 40 + 60);
  assert.equal(P.levelUpCoins(4, 4), 0);
  const r = P.addXP(300); // level 1 → 3
  assert.equal(r.level, 3);
  assert.equal(r.levelCoins, 100);
  assert.equal(P.coinBalance(), 100);
  const g = P.recordGame({ won: true, points: 0 }); // 340 XP, no new level
  assert.ok(!g.coinLines.some((l) => l.label.startsWith('Level')));
});

test('a new player can buy something within the first few games', () => {
  P._reset();
  P.claimDailyBonus('2026-12-01');
  P.recordGame();
  P.recordGame({ won: true, points: 18 });
  P.recordGame();
  const cheapest = Math.min(...ITEMS.filter((i) => i.price > 0).map((i) => i.price));
  assert.ok(P.coinBalance() >= cheapest, `${P.coinBalance()} coins after 3 games, cheapest is ${cheapest}`);
});

test('buying spends coins, equips the item and can\'t go negative', () => {
  P._reset({ wallet: { earned: 60 } });
  const silver = getItem('frame-silver');
  const r = P.buyItem('frame-silver');
  assert.equal(r.ok, true);
  assert.equal(r.balance, 60 - silver.price);
  assert.ok(P.isOwned('frame-silver'));
  assert.equal(P.getEquipped().frame, 'frame-silver');
  // Too expensive: nothing changes.
  const crown = P.buyItem('frame-crown');
  assert.deepEqual(crown, { ok: false, reason: 'short', balance: 10 });
  assert.equal(P.isOwned('frame-crown'), false);
  assert.equal(P.getEquipped().frame, 'frame-silver');
  // Already owned, free and unknown items cost nothing.
  assert.equal(P.buyItem('frame-silver').reason, 'owned');
  assert.equal(P.buyItem('back-classic').reason, 'owned');
  assert.equal(P.buyItem('nope').reason, 'unknown');
  assert.equal(P.coinBalance(), 10);
  // Spend down to exactly 0, then nothing more.
  P.addCoins(40);
  assert.equal(P.buyItem('back-ember').balance, 0);
  assert.equal(P.buyItem('back-lagoon').reason, 'short');
  assert.equal(P.coinBalance(), 0);
  // Negative and junk amounts never take coins away.
  P.addCoins(-500);
  P.addCoins(NaN);
  assert.equal(P.coinBalance(), 0);
});

test('equip only what you own; free defaults always', () => {
  P._reset({ wallet: { earned: 500 } });
  assert.equal(P.equipItem('table-sunset'), false);
  P.buyItem('table-sunset');
  assert.equal(P.equipItem('table-midnight'), true);
  assert.equal(P.getEquipped().table, 'table-midnight');
  assert.equal(P.equipItem('table-sunset'), true);
  assert.equal(P.equipItem('table-sunset'), false); // already on
  assert.equal(P.equipItem('back-gold'), false);
});

test('a tampered or broken save can\'t make coins negative or give free items', () => {
  P._reset({ wallet: { earned: 20, spent: 999, owned: ['back-gold', 'fake', 'back-classic'], equip: { back: 'back-candy', table: 'x', frame: 'frame-none' } } });
  assert.equal(P.coinBalance(), 0);
  assert.deepEqual(P.getProgress().wallet.owned, ['back-gold']);
  assert.equal(P.getEquipped().back, 'back-classic'); // candy isn't owned
  assert.equal(P.getEquipped().table, DEFAULTS.table);
  // Owned items count as spent even if `spent` was lost.
  P._reset({ wallet: { earned: 600, spent: 0, owned: ['back-gold'] } });
  assert.equal(P.coinBalance(), 100);
  P._reset({ wallet: { earned: -5, spent: 'x' } });
  assert.equal(P.coinBalance(), 0);
});

test('coins are saved with progress on this device', () => {
  P._reset({ wallet: { earned: 100 } });
  P.buyItem('back-ember');
  P.recordGame({ won: true, points: 10 });
  const s = saved();
  assert.equal(s.wallet.earned, 100 + P.COINS.played + P.COINS.win);
  assert.equal(s.wallet.spent, 50);
  assert.deepEqual(s.wallet.owned, ['back-ember']);
  assert.equal(s.wallet.equip.back, 'back-ember');
  // Reloading from what was saved gives the same wallet.
  P._reset(s);
  assert.equal(P.coinBalance(), 100 + 28 - 50);
  assert.equal(P.getEquipped().back, 'back-ember');
});

test('account copies merge without refunds or minted coins', () => {
  // This device bought Ember (50); the account copy is older and richer in earnings.
  P._reset({ wallet: { earned: 100, spent: 50, owned: ['back-ember'], equip: { back: 'back-ember' } } });
  P.mergeProgress({ wallet: { earned: 140, spent: 0, owned: [], equip: {} } });
  assert.equal(P.getProgress().wallet.earned, 140);
  assert.equal(P.coinBalance(), 90);
  assert.equal(P.getEquipped().back, 'back-ember');
  // Another device bought Silver: joined, paid for, and worn here since this slot was default.
  P.mergeProgress({ wallet: { earned: 140, spent: 50, owned: ['frame-silver'], equip: { frame: 'frame-silver' } } });
  assert.deepEqual([...P.getProgress().wallet.owned].sort(), ['back-ember', 'frame-silver']);
  assert.equal(P.getProgress().wallet.spent, 100);
  assert.equal(P.coinBalance(), 40);
  assert.equal(P.getEquipped().frame, 'frame-silver');
  // A remote choice never overrides one made here.
  P.mergeProgress({ wallet: { owned: ['back-lagoon'], earned: 140, spent: 150, equip: { back: 'back-lagoon' } } });
  assert.equal(P.getEquipped().back, 'back-ember');
  assert.ok(P.coinBalance() >= 0);
  // Old copies without a wallet leave it alone.
  P.mergeProgress({ xp: 5 });
  assert.equal(P.getProgress().wallet.owned.length, 3);
});
