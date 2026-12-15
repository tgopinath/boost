import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRules, roundsFor, ruleErrors, visibleClockMs, onlineTimeoutMs, teamKey, rulesSummary } from '../src/engine/rules.js';
import { getDifficulty } from '../src/engine/difficulty.js';
import { createKnockout, createSeries, nextMatch, recordMatch, recordSeries, simulateDuel } from '../src/engine/tournament.js';
import { seeded } from '../src/engine/rng.js';

test('house rules keep only known values', () => {
  const r = normalizeRules({ handSize: 9, target: 100, clock: '10', specials: 'yes', mode: 'teams', extra: 1 });
  assert.deepEqual(r, { mode: 'teams', handSize: 4, target: 100, clock: '10', rounds: 'level', specials: false });
  assert.match(rulesSummary(r), /2v2 teams · 4 cards · to 100 points · 10 s clock/);
});

test('rounds and clocks follow the rules', () => {
  const med = getDifficulty('medium');
  const hard = getDifficulty('hard');
  assert.equal(roundsFor(med, 4, normalizeRules()), 20);
  assert.equal(roundsFor(med, 4, normalizeRules({ rounds: 'short' })), 12);
  assert.equal(roundsFor(med, 4, normalizeRules({ rounds: 'long' })), 30);
  assert.equal(visibleClockMs(med, normalizeRules()), 0);
  assert.equal(visibleClockMs(hard, normalizeRules()), 12000);
  assert.equal(visibleClockMs(hard, normalizeRules(), true), 15000);
  assert.equal(visibleClockMs(hard, normalizeRules({ clock: 'off' })), 0);
  assert.equal(visibleClockMs(med, normalizeRules({ clock: '20' })), 20000);
  assert.equal(onlineTimeoutMs(med, normalizeRules()), 45000);
});

test('teams need four players, a knockout three', () => {
  assert.deepEqual(ruleErrors(normalizeRules({ mode: 'teams' }), 4), []);
  assert.equal(ruleErrors(normalizeRules({ mode: 'teams' }), 5).length, 1);
  assert.equal(ruleErrors(normalizeRules({ mode: 'knockout' }), 2).length, 1);
  assert.equal(teamKey('b', 'a'), teamKey('a', 'b'));
});

const entrants = (n) => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, name: `P${i}`, isBot: i > 0 }));

for (let n = 2; n <= 8; n++) {
  test(`a knockout for ${n} players finishes with one champion`, () => {
    const t = createKnockout(entrants(n), seeded(n));
    assert.equal(JSON.stringify(t).includes('[['), false); // no nested arrays: Firestore can store it
    let games = 0;
    for (let m = nextMatch(t); m; m = nextMatch(t)) {
      assert.notEqual(m.a, m.b);
      assert.ok(recordMatch(t, m.r, m.m, m.a));
      games++;
    }
    assert.equal(games, n - 1);
    assert.ok(t.champion);
    assert.equal(recordMatch(t, 0, 0, 'nobody'), false);
  });
}

test('a knockout refuses more than 8 players', () => {
  assert.throws(() => createKnockout(entrants(9)));
});

test('a series ends when someone reaches the target, draws do not count', () => {
  const t = createSeries(entrants(3), 2);
  recordSeries(t, 'k1');
  recordSeries(t, null);
  recordSeries(t, 'k2');
  assert.equal(t.champion, null);
  recordSeries(t, 'k1');
  assert.equal(t.champion, 'k1');
  assert.equal(t.played, 4);
  assert.equal(recordSeries(t, 'k2'), false);
});

test('bot duels resolve instantly', () => {
  let n = 0;
  const makeCards = () => { n++; return ['a', 'b'].flatMap((g) => [0, 1, 2, 3].map((k) => ({ id: `${g}${k}${n}`, matchingGroupId: g }))); };
  for (let s = 0; s < 20; s++) {
    const w = simulateDuel('x', 'y', { makeCards, rng: seeded(s), maxRounds: 14 });
    assert.ok(w === 'x' || w === 'y');
  }
});
