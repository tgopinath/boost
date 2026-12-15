// XP, levels, the daily login bonus and daily-challenge results. Stored on this device
// (localStorage). baniantree.js also keeps a copy in the player's Baniantree account.

import { load, save } from './storage.js';

export const XP = {
  played: 10, draw: 5, win: 30, matchWin: 40, champion: 80,
  dailyDone: 20, dailyWin: 60,
};

/** XP needed to reach a level: 0, 100, 300, 600, 1000, … */
export const xpForLevel = (level) => 50 * level * (level - 1);

export function levelFor(xp) {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  return level;
}

/** { level, into, span, pct } for a progress bar. */
export function levelProgress(xp) {
  const level = levelFor(xp);
  const from = xpForLevel(level);
  const span = xpForLevel(level + 1) - from;
  return { level, into: xp - from, span, pct: Math.round(((xp - from) / span) * 100) };
}

/** Daily bonus for a login streak of `streak` days: 20 on day 1, up to 80 from day 7. */
export const dailyBonusFor = (streak) => 20 + 10 * (Math.min(Math.max(streak, 1), 7) - 1);

/** Local calendar day, YYYY-MM-DD. */
export function localDay(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function dayBefore(key) {
  const [y, m, d] = key.split('-').map(Number);
  return localDay(new Date(y, m - 1, d - 1));
}

const EMPTY = () => ({
  xp: 0, streak: 0, lastDay: '', games: 0, wins: 0,
  daily: { results: {}, streak: 0, lastWon: '' }, trophies: {},
});

let state = normalize(load('progress', null));
const listeners = new Set();

function normalize(s) {
  const out = EMPTY();
  if (!s || typeof s !== 'object') return out;
  for (const k of ['xp', 'streak', 'games', 'wins']) if (Number.isFinite(s[k]) && s[k] >= 0) out[k] = Math.floor(s[k]);
  if (typeof s.lastDay === 'string') out.lastDay = s.lastDay;
  if (s.daily && typeof s.daily === 'object') {
    out.daily.results = s.daily.results && typeof s.daily.results === 'object' ? { ...s.daily.results } : {};
    out.daily.streak = Number.isFinite(s.daily.streak) ? s.daily.streak : 0;
    out.daily.lastWon = typeof s.daily.lastWon === 'string' ? s.daily.lastWon : '';
  }
  if (s.trophies && typeof s.trophies === 'object') out.trophies = { ...s.trophies };
  return out;
}

function commit() {
  // Keep only the last two weeks of daily results.
  const days = Object.keys(state.daily.results).sort();
  for (const d of days.slice(0, Math.max(0, days.length - 14))) delete state.daily.results[d];
  save('progress', state);
  listeners.forEach((fn) => { try { fn(state); } catch { /* listener errors stay local */ } });
}

export const getProgress = () => state;
export const onProgress = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Adds XP. Returns { gained, xp, level, leveledUp }. */
export function addXP(n) {
  const before = levelFor(state.xp);
  state.xp += Math.max(0, Math.round(n));
  const level = levelFor(state.xp);
  commit();
  return { gained: Math.round(n), xp: state.xp, level, leveledUp: level > before };
}

/** Once a day: returns { bonus, streak, level, leveledUp } the first time, then null. */
export function claimDailyBonus(today = localDay()) {
  if (state.lastDay === today) return null;
  state.streak = state.lastDay === dayBefore(today) ? state.streak + 1 : 1;
  state.lastDay = today;
  const bonus = dailyBonusFor(state.streak);
  const r = addXP(bonus);
  return { bonus, streak: state.streak, level: r.level, leveledUp: r.leveledUp };
}

/**
 * A finished game. Returns the XP gained and a list of { label, xp } lines for the result screen.
 * won: a human on this device (or their team) won. points: BOOST points scored.
 */
export function recordGame({ won = false, draw = false, points = 0, matchWon = false, champion = false } = {}) {
  const lines = [{ label: 'Game played', xp: XP.played }];
  if (won) lines.push({ label: 'BOOST', xp: XP.win + Math.floor(points / 2) });
  else if (draw) lines.push({ label: 'Draw', xp: XP.draw });
  if (matchWon) lines.push({ label: 'Match won', xp: XP.matchWin });
  if (champion) lines.push({ label: 'Champion', xp: XP.champion });
  state.games++;
  if (won) state.wins++;
  const total = lines.reduce((a, l) => a + l.xp, 0);
  return { ...addXP(total), lines };
}

/** A daily challenge finished. Keeps the best result of the day. */
export function recordDaily(dateKey, { won, rounds, points }) {
  const prev = state.daily.results[dateKey];
  const lines = [];
  if (!prev) lines.push({ label: 'Daily challenge', xp: XP.dailyDone });
  if (won && !prev?.won) {
    lines.push({ label: 'Daily win', xp: XP.dailyWin });
    state.daily.streak = state.daily.lastWon === utcDayBefore(dateKey) ? state.daily.streak + 1 : 1;
    state.daily.lastWon = dateKey;
  }
  const better = !prev || (won && (!prev.won || rounds < prev.rounds));
  if (better) state.daily.results[dateKey] = { won: !!won, rounds, points: points || 0, tries: (prev?.tries || 0) + 1 };
  else state.daily.results[dateKey] = { ...prev, tries: (prev.tries || 0) + 1 };
  const total = lines.reduce((a, l) => a + l.xp, 0);
  const r = total ? addXP(total) : (commit(), { gained: 0, xp: state.xp, level: levelFor(state.xp), leveledUp: false });
  return { ...r, lines, best: state.daily.results[dateKey], streak: state.daily.streak };
}

export function utcDayBefore(key) {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function noteTrophy(id, title, emoji) {
  if (state.trophies[id]) return false;
  state.trophies[id] = { title, emoji, at: Date.now() };
  commit();
  return true;
}

/** Merges a copy from the cloud: XP and counts by max, days by the later one, records joined. */
export function mergeProgress(remote) {
  const r = normalize(remote);
  state.xp = Math.max(state.xp, r.xp);
  state.games = Math.max(state.games, r.games);
  state.wins = Math.max(state.wins, r.wins);
  if (r.lastDay > state.lastDay) { state.lastDay = r.lastDay; state.streak = r.streak; }
  if (r.daily.lastWon > state.daily.lastWon) { state.daily.lastWon = r.daily.lastWon; state.daily.streak = r.daily.streak; }
  for (const [d, v] of Object.entries(r.daily.results)) {
    const mine = state.daily.results[d];
    if (!mine || (v.won && (!mine.won || v.rounds < mine.rounds))) state.daily.results[d] = v;
  }
  state.trophies = { ...r.trophies, ...state.trophies };
  commit();
}

/** For tests. */
export function _reset(s = null) { state = normalize(s); }
