// The daily challenge: you against three bots, with a deck seeded by the date (UTC),
// so everyone gets the same cards, the same deal and the same twist that day.

import { seeded } from './engine/rng.js';
import { normalizeRules } from './engine/rules.js';

const CATEGORIES = ['animals', 'birds', 'fruits', 'vegetables', 'vehicles', 'countries', 'characters', 'objects', 'symbols', 'words', 'glyphs', 'patterns'];
const TWISTS = [
  { id: 'classic', label: 'Classic', rules: {} },
  { id: 'specials', label: 'Special cards', rules: { specials: true } },
  { id: 'quick', label: 'Three-card hands', rules: { handSize: 3 } },
  { id: 'big', label: 'Five-card hands', rules: { handSize: 5 } },
  { id: 'clock', label: '10-second clock', rules: { clock: '10' } },
  { id: 'short', label: 'Short game', rules: { rounds: 'short' } },
];
const BOTS = ['Rex', 'Mia', 'Juno', 'Ollie', 'Zara', 'Kiko', 'Bea', 'Taj', 'Nova', 'Pip'];
const EPOCH = Date.UTC(2026, 0, 1);

export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

/** Challenge number: #1 was 1 January 2026. */
export const challengeNumber = (dateKey) => Math.floor((Date.parse(`${dateKey}T00:00:00Z`) - EPOCH) / 86400000) + 1;

export function dailyConfig(dateKey = utcDay()) {
  const rng = seeded(`boost-daily:${dateKey}`);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const source = pick(CATEGORIES);
  const twist = pick(TWISTS);
  const difficulty = rng() < 0.3 ? 'hard' : 'medium';
  const bots = [];
  while (bots.length < 3) { const b = pick(BOTS); if (!bots.includes(b)) bots.push(b); }
  return {
    dateKey,
    number: challengeNumber(dateKey),
    seed: `boost-daily:${dateKey}:deal`,
    sources: [source],
    difficulty,
    twist,
    rules: normalizeRules({ ...twist.rules, mode: 'ffa' }),
    bots,
  };
}

export function shareText(cfg, result) {
  return result?.won
    ? `BOOST daily #${cfg.number}: I won in ${result.rounds} round${result.rounds === 1 ? '' : 's'}. Can you beat it?`
    : `BOOST daily #${cfg.number}: no BOOST for me today. Your turn.`;
}
