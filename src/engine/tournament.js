// Tournaments. Pure data, so the same object works on one device and in an online room
// (it is stored in the room doc, so it uses no nested arrays).
//
//   series:   everyone plays every game; the first to win `need` games takes it.
//   knockout: a bracket of one-on-one games for up to 8 players. Byes fill the gaps.
//
// Entrants are { key, name, isBot }. key is whatever the caller uses to know a player.

import { shuffle } from '../util.js';
import { BoostGame, canBoost } from './game.js';
import { botPick } from './bots.js';

const entrantMap = (list) => Object.fromEntries(list.map((e) => [e.key, { name: e.name, isBot: !!e.isBot }]));

export function createSeries(entrants, need = 2) {
  return { kind: 'series', need, order: entrants.map((e) => e.key), entrants: entrantMap(entrants), wins: {}, played: 0, champion: null };
}

export function createKnockout(entrants, rng = Math.random) {
  const n = entrants.length;
  if (n < 2 || n > 8) throw new Error('A knockout needs 2 to 8 players.');
  let size = 2;
  while (size < n) size *= 2;
  const seeded = shuffle(entrants.map((e) => e.key), rng);
  const byes = size - n;
  const first = [];
  let k = 0;
  for (let m = 0; m < size / 2; m++) {
    const a = seeded[k++];
    const b = m < byes ? null : seeded[k++];
    first.push({ a, b, winner: b ? null : a, bye: !b });
  }
  const rounds = [{ matches: first }];
  for (let s = size / 4; s >= 1; s /= 2) rounds.push({ matches: Array.from({ length: s }, () => ({ a: null, b: null, winner: null })) });
  const t = { kind: 'knockout', size, rounds, entrants: entrantMap(entrants), champion: null };
  advance(t);
  return t;
}

/** Moves winners into the next round's slots and sets the champion. */
function advance(t) {
  for (let r = 0; r < t.rounds.length - 1; r++) {
    t.rounds[r].matches.forEach((m, i) => {
      const next = t.rounds[r + 1].matches[i >> 1];
      next[i % 2 ? 'b' : 'a'] = m.winner || null;
    });
  }
  t.champion = t.rounds[t.rounds.length - 1].matches[0].winner || null;
}

/** The next knockout game still to play: { r, m, a, b }, or null when the bracket is done. */
export function nextMatch(t) {
  if (t?.kind !== 'knockout' || t.champion) return null;
  for (let r = 0; r < t.rounds.length; r++) {
    const i = t.rounds[r].matches.findIndex((m) => m.a && m.b && !m.winner);
    if (i >= 0) { const m = t.rounds[r].matches[i]; return { r, m: i, a: m.a, b: m.b }; }
  }
  return null;
}

export function recordMatch(t, r, m, winnerKey) {
  const match = t.rounds[r]?.matches[m];
  if (!match || match.winner || (winnerKey !== match.a && winnerKey !== match.b)) return false;
  match.winner = winnerKey;
  advance(t);
  return true;
}

/** Records one finished series game. winnerKey null = a draw (doesn't count). */
export function recordSeries(t, winnerKey) {
  if (t?.kind !== 'series' || t.champion) return false;
  t.played++;
  if (!winnerKey) return true;
  t.wins[winnerKey] = (t.wins[winnerKey] || 0) + 1;
  if (t.wins[winnerKey] >= t.need) t.champion = winnerKey;
  return true;
}

export const roundName = (t, r) => {
  const left = t.rounds.length - r;
  return left === 1 ? 'Final' : left === 2 ? 'Semi-finals' : 'Quarter-finals';
};

/**
 * Plays a bot-against-bot knockout game instantly. makeCards() returns a fresh 2-group deck.
 * Replays a draw a few times, then tosses a coin.
 */
export function simulateDuel(a, b, { makeCards, rng = Math.random, maxRounds = 14, handSize = 4 }) {
  for (let tries = 0; tries < 4; tries++) {
    const game = new BoostGame({
      players: [{ id: a, name: a, isBot: true }, { id: b, name: b, isBot: true }],
      cards: makeCards(), rng, maxRounds, handSize,
    });
    for (;;) {
      const ready = game.players.filter((p) => canBoost(p.hand, handSize));
      if (ready.length) return ready[Math.floor(rng() * ready.length)].id;
      if (game.isLastRound) break;
      game.players.forEach((p) => game.pick(p.id, botPick(p, rng, 0.1, game.round)));
      game.pass();
    }
  }
  return rng() < 0.5 ? a : b;
}
