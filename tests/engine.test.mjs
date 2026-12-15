// Engine tests: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoostGame, canBoost, SKIP_PICK } from '../src/engine/game.js';
import { botMove } from '../src/engine/bots.js';
import { seeded } from '../src/engine/rng.js';
import { encodePick, decodePick, SPECIAL_IDS } from '../src/engine/specials.js';

/** n groups of `size` plain cards. */
function cards(n, size) {
  const out = [];
  for (let g = 0; g < n; g++) for (let k = 0; k < size; k++) out.push({ id: `c${g}-${k}`, matchingGroupId: `g${g}` });
  return out;
}
const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true }));
const groupTally = (game) => {
  const m = {};
  for (const p of game.players) for (const c of p.hand) m[c.matchingGroupId] = (m[c.matchingGroupId] || 0) + 1;
  return m;
};

test('canBoost needs a full hand from one group', () => {
  const g = (ids) => ids.map((x, i) => ({ id: `${i}`, matchingGroupId: x }));
  assert.equal(canBoost(g(['a', 'a', 'a', 'a'])), true);
  assert.equal(canBoost(g(['a', 'a', 'a', 'b'])), false);
  assert.equal(canBoost(g(['a', 'a', 'a'])), true);
  assert.equal(canBoost(g(['a', 'a', 'a']), 4), false);
  assert.equal(canBoost(g(['a', 'a', 'a', 'a', 'a']), 5), true);
  assert.equal(canBoost(g(['a', 'a'])), false);
});

for (const size of [3, 4, 5]) {
  test(`deals ${size}-card hands with no BOOST at the start`, () => {
    const game = new BoostGame({ players: players(5), cards: cards(5, size), handSize: size, rng: seeded(size) });
    for (const p of game.players) {
      assert.equal(p.hand.length, size);
      assert.equal(canBoost(p.hand, size), false);
    }
  });
}

test('a deck of the wrong size is refused', () => {
  assert.throws(() => new BoostGame({ players: players(3), cards: cards(3, 4), handSize: 5 }));
});

test('plain pass moves every picked card one seat left', () => {
  const game = new BoostGame({ players: players(4), cards: cards(4, 4), rng: seeded(1) });
  const picks = game.players.map((p) => p.hand[0].id);
  game.players.forEach((p, i) => assert.ok(game.pick(p.id, picks[i])));
  assert.ok(game.pass());
  game.players.forEach((p, i) => assert.equal(p.received, picks[(i + 3) % 4]));
  assert.equal(game.round, 2);
});

test('Skip: you keep your hand and cards go around you', () => {
  const game = new BoostGame({ players: players(4), cards: cards(4, 4), rng: seeded(2) });
  const [a, b, c, d] = game.players;
  a.action = 'skip';
  const handA = a.hand.map((x) => x.id).join();
  const picks = game.players.map((p) => p.hand[0].id);
  assert.ok(game.pick(a.id, null, true));
  assert.equal(a.pick, SKIP_PICK);
  [b, c, d].forEach((p) => game.pick(p.id, p.hand[0].id));
  game.pass();
  assert.equal(a.hand.map((x) => x.id).join(), handA);
  assert.equal(b.received, picks[3]); // D's card skips A and lands with B
  assert.equal(a.action, null);
  assert.equal(b.action, 'skip'); // the used card travels left
  assert.deepEqual(game.events, [{ type: 'skip', by: a.id, target: b.id }]);
});

test('Swap: trade your picked card with the player on your left', () => {
  const game = new BoostGame({ players: players(3), cards: cards(3, 4), rng: seeded(3) });
  const [a, b] = game.players;
  a.action = 'swap';
  const give = a.hand[1].id;
  game.pick(a.id, give, true);
  game.players.slice(1).forEach((p) => game.pick(p.id, p.hand[0].id));
  game.pass();
  assert.ok(!a.hand.some((x) => x.id === give));
  assert.ok(b.hand.some((x) => x.id === give));
  assert.equal(groupTally(game).g0 + groupTally(game).g1 + groupTally(game).g2, 12);
});

test('Freeze: the player on your left cannot BOOST next round', () => {
  const game = new BoostGame({ players: players(3), cards: cards(3, 4), rng: seeded(4) });
  const [a, b] = game.players;
  a.action = 'freeze';
  game.players.forEach((p) => game.pick(p.id, p.hand[0].id, p === a));
  game.pass();
  assert.equal(game.isFrozen(b), true);
  b.hand = cards(1, 4); // give B a full set
  assert.equal(game.canBoostNow(b), false);
  assert.deepEqual(game.declare(b.id), { ok: false, reason: 'frozen' });
  game.players.forEach((p) => game.pick(p.id, p.hand[0].id));
  game.pass();
  assert.equal(game.isFrozen(b), false);
});

test('special cards are dealt to about half the table, and only when switched on', () => {
  const off = new BoostGame({ players: players(6), cards: cards(6, 4), rng: seeded(5) });
  assert.equal(off.players.filter((p) => p.action).length, 0);
  const on = new BoostGame({ players: players(6), cards: cards(6, 4), rng: seeded(5), specials: true });
  assert.equal(on.players.filter((p) => p.action).length, 3);
  for (const p of on.players) if (p.action) assert.ok(SPECIAL_IDS.includes(p.action));
});

test('random bot games with specials keep every group whole and every hand full', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const size = 3 + (seed % 3);
    const n = 2 + (seed % 7);
    const rng = seeded(seed);
    const game = new BoostGame({ players: players(n), cards: cards(n, size), handSize: size, rng, specials: true, maxRounds: 40 });
    while (game.phase !== 'over') {
      const ready = game.eligible();
      if (ready.length) { assert.ok(game.declare(ready[0].id).ok); break; }
      if (game.isLastRound) { game.endInDraw(); break; }
      for (const p of game.players) { const m = botMove(p, game, rng, 0.1); assert.ok(game.pick(p.id, m.cardId, m.useAction)); }
      assert.ok(game.pass());
      for (const p of game.players) assert.equal(p.hand.length, size);
      for (const v of Object.values(groupTally(game))) assert.equal(v, size);
      const ids = game.players.flatMap((p) => p.hand.map((c) => c.id));
      assert.equal(new Set(ids).size, n * size);
      assert.ok(game.players.filter((p) => p.action).length <= Math.ceil(n / 2));
    }
    assert.equal(game.phase, 'over');
  }
});

test('online picks carry the special card', () => {
  assert.equal(encodePick('card_1', null), 'card_1');
  assert.deepEqual(decodePick(encodePick('card_1', 'freeze')), { cardId: 'card_1', action: 'freeze' });
  assert.deepEqual(decodePick(encodePick(null, 'skip')), { cardId: null, action: 'skip' });
  assert.deepEqual(decodePick('card_9'), { cardId: 'card_9', action: null });
  assert.deepEqual(decodePick('act:nuke:card_1'), { cardId: 'act:nuke:card_1', action: null });
});
