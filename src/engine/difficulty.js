// Difficulty levels. One place decides how quick the bots are, what help the table shows,
// how many rounds a game gets and what a BOOST is worth.

export const DIFFICULTY = {
  easy: {
    id: 'easy', label: 'Easy',
    blurb: 'Slow bots. The card to pass is suggested. Plenty of rounds.',
    reaction: [2600, 4200], // ms a bot takes to call BOOST once it has it
    think: [900, 1700],     // ms a bot takes to pick a card
    slip: 0.3,              // chance a bot passes a random card
    hint: true, meter: true, cue: true,
    turnMs: 0,              // local turn timer (0 = none)
    onlineTurnMs: 45000,
    rounds: (n) => 10 + 4 * n,
    points: 10,
  },
  medium: {
    id: 'medium', label: 'Medium',
    blurb: 'Fair bots. The match meter shows how close you are.',
    reaction: [1500, 2600], think: [500, 1300], slip: 0.1,
    hint: false, meter: true, cue: true,
    turnMs: 0, onlineTurnMs: 45000,
    rounds: (n) => 8 + 3 * n,
    points: 20,
  },
  hard: {
    id: 'hard', label: 'Hard',
    blurb: 'Quick bots, no meter, no BOOST glow, 12 seconds a turn, fewer rounds.',
    reaction: [700, 1300], think: [300, 800], slip: 0.03,
    hint: false, meter: false, cue: false,
    turnMs: 12000, onlineTurnMs: 15000,
    rounds: (n) => 6 + 2 * n,
    points: 30,
  },
};

export const DIFFICULTY_IDS = Object.keys(DIFFICULTY);
const LEGACY = { relaxed: 'easy', normal: 'medium', fast: 'hard' }; // old "bot speed" values

export const getDifficulty = (id) => DIFFICULTY[id] || DIFFICULTY[LEGACY[id]] || DIFFICULTY.medium;

/** A BOOST scores the level's points plus one for every round left unused. */
export const boostPoints = (level, round, maxRounds) =>
  getDifficulty(level).points + Math.max(0, (maxRounds || 0) - round);

export const between = ([a, b], rng = Math.random) => a + rng() * (b - a);
