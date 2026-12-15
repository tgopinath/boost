// House rules: the host's settings for a room. Everything defaults to the classic game.

export const RULE_DEFAULTS = {
  mode: 'ffa',        // ffa | teams | series2 | series3 | knockout
  handSize: 4,        // cards in a hand, and cards per matching group
  target: 0,          // match ends when someone reaches this many points (0 = off)
  clock: 'level',     // level | off | 20 | 10   (seconds a turn)
  rounds: 'level',    // level | short | long
  specials: false,    // Swap, Skip and Freeze cards
};

export const RULE_CHOICES = {
  mode: [
    ['ffa', 'Everyone', 'Every player for themselves.'],
    ['teams', '2v2 teams', 'Four players. Partners sit opposite and share a score.'],
    ['series2', 'First to 2', 'A series: the first to win 2 games takes it.'],
    ['series3', 'First to 3', 'A series: the first to win 3 games takes it.'],
    ['knockout', 'Knockout', 'A bracket of one-on-one games, up to 8 players.'],
  ],
  handSize: [[3, '3 cards'], [4, '4 cards'], [5, '5 cards']],
  target: [[0, 'Off'], [50, '50'], [100, '100'], [200, '200']],
  clock: [['level', 'Level'], ['off', 'Off'], ['20', '20 s'], ['10', '10 s']],
  rounds: [['level', 'Level'], ['short', 'Short'], ['long', 'Long']],
  specials: [[false, 'Off'], [true, 'On']],
};

const allowed = (key, v) => RULE_CHOICES[key].some(([x]) => x === v);

export function normalizeRules(r = {}) {
  const out = { ...RULE_DEFAULTS };
  for (const key of Object.keys(RULE_DEFAULTS)) if (r && allowed(key, r[key])) out[key] = r[key];
  return out;
}

export const isTeams = (rules, n) => rules.mode === 'teams' && n === 4;
export const isSeries = (rules) => rules.mode === 'series2' || rules.mode === 'series3';
export const seriesNeed = (rules) => (rules.mode === 'series3' ? 3 : 2);
export const isKnockout = (rules) => rules.mode === 'knockout';
export const isTournament = (rules) => isSeries(rules) || isKnockout(rules);

/** Rounds in a game for n players. */
export function roundsFor(level, n, rules) {
  const base = level.rounds(n);
  if (rules.rounds === 'short') return Math.max(4, Math.round(base * 0.6));
  if (rules.rounds === 'long') return Math.round(base * 1.5);
  return base;
}

/** The turn clock players see, in ms (0 = none). */
export function visibleClockMs(level, rules, online = false) {
  if (rules.clock === 'off') return 0;
  if (rules.clock === '20') return 20000;
  if (rules.clock === '10') return 10000;
  return level.turnMs ? (online ? level.onlineTurnMs : level.turnMs) : 0;
}

/** Online, a quiet phone always gets a pick made for it in the end. */
export const onlineTimeoutMs = (level, rules) => visibleClockMs(level, rules, true) || level.onlineTurnMs || 45000;

/** Problems with these rules for n players, as short sentences. */
export function ruleErrors(rules, n) {
  const errs = [];
  if (rules.mode === 'teams' && n !== 4) errs.push('2v2 teams need exactly 4 players.');
  if (rules.mode === 'knockout' && n < 3) errs.push('A knockout needs at least 3 players.');
  return errs;
}

export function rulesSummary(rules) {
  const label = (key) => RULE_CHOICES[key].find(([v]) => v === rules[key])?.[1] || '';
  const bits = [label('mode'), `${rules.handSize} cards`];
  if (rules.target) bits.push(`to ${rules.target} points`);
  if (rules.clock !== 'level') bits.push(rules.clock === 'off' ? 'no clock' : `${rules.clock} s clock`);
  if (rules.rounds !== 'level') bits.push(`${rules.rounds} games`);
  if (rules.specials) bits.push('special cards');
  return bits.join(' · ');
}

/* Teams: seats 0 and 2 against seats 1 and 3, so partners sit opposite. */
export const TEAM_NAMES = ['Sun', 'Moon'];
export const TEAM_ICONS = ['☀️', '🌙'];
export const teamOf = (seat) => seat % 2;
export const partnerSeat = (seat) => (seat + 2) % 4;
/** A team's score key, from its two members' own keys. */
export const teamKey = (a, b) => `team:${[a, b].sort().join('+')}`;
