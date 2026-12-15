import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/cards/formats.js';
import '../src/cards/packs.js';
import {
  levelFor, xpForLevel, levelProgress, dailyBonusFor, claimDailyBonus, recordGame, recordDaily, mergeProgress,
  getProgress, dayBefore, _reset,
} from '../src/progress.js';
import { dailyConfig, challengeNumber } from '../src/daily.js';
import { buildPool, generateDeck } from '../src/engine/deck.js';
import { BoostGame } from '../src/engine/game.js';
import { seeded } from '../src/engine/rng.js';

test('levels', () => {
  assert.equal(xpForLevel(1), 0);
  assert.equal(xpForLevel(2), 100);
  assert.equal(levelFor(0), 1);
  assert.equal(levelFor(99), 1);
  assert.equal(levelFor(100), 2);
  assert.equal(levelFor(300), 3);
  assert.deepEqual(levelProgress(150), { level: 2, into: 50, span: 200, pct: 25 });
});

test('daily login bonus grows with the streak and resets after a gap', () => {
  _reset();
  assert.equal(dailyBonusFor(1), 20);
  assert.equal(dailyBonusFor(9), 80);
  assert.equal(claimDailyBonus('2026-12-01').bonus, 20);
  assert.equal(claimDailyBonus('2026-12-01'), null);
  assert.equal(claimDailyBonus('2026-12-02').streak, 2);
  assert.equal(claimDailyBonus('2026-12-05').streak, 1);
  assert.equal(getProgress().xp, 20 + 30 + 20);
  assert.equal(dayBefore('2026-03-01'), '2026-02-28');
});

test('games and dailies give XP once', () => {
  _reset();
  const g = recordGame({ won: true, points: 24 });
  assert.equal(g.gained, 10 + 30 + 12);
  const d1 = recordDaily('2026-12-10', { won: false, rounds: 20, points: 0 });
  assert.equal(d1.gained, 20);
  const d2 = recordDaily('2026-12-10', { won: true, rounds: 9, points: 25 });
  assert.equal(d2.gained, 60);
  const d3 = recordDaily('2026-12-10', { won: true, rounds: 7, points: 27 });
  assert.equal(d3.gained, 0);
  assert.equal(d3.best.rounds, 7);
  assert.equal(d3.best.tries, 3);
  recordDaily('2026-12-11', { won: true, rounds: 8, points: 20 });
  assert.equal(getProgress().daily.streak, 2);
});

test('cloud copies merge by max', () => {
  _reset({ xp: 500, games: 3 });
  mergeProgress({ xp: 200, games: 9, trophies: { a: { title: 'A' } } });
  assert.equal(getProgress().xp, 500);
  assert.equal(getProgress().games, 9);
  assert.ok(getProgress().trophies.a);
});

test('the daily challenge is the same for everyone on a day', () => {
  const a = dailyConfig('2026-12-15');
  const b = dailyConfig('2026-12-15');
  assert.deepEqual(a, b);
  assert.equal(a.number, challengeNumber('2026-12-15'));
  assert.equal(challengeNumber('2026-01-01'), 1);
  const deal = (cfg) => {
    const list = [{ name: 'You' }, ...cfg.bots.map((name) => ({ name }))];
    const pool = buildPool(cfg.sources, { playerNames: list.map((p) => p.name) });
    const deck = generateDeck(pool, 4, seeded(cfg.seed), cfg.rules.handSize);
    const game = new BoostGame({
      players: list.map((p, i) => ({ id: `p${i}`, name: p.name })), cards: deck.cards,
      rng: seeded(`${cfg.seed}:game`), handSize: cfg.rules.handSize, specials: cfg.rules.specials,
    });
    return game.players.map((p) => p.hand.map((c) => `${c.title}/${c.style}/${c.theme}`).join(',') + `|${p.action}`).join(';');
  };
  assert.equal(deal(a), deal(b));
  const days = new Set(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'].map((d) => deal(dailyConfig(d))));
  assert.equal(days.size, 4);
});
