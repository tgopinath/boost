// XP, levels, coins, the daily login bonus and daily-challenge results. Stored on this device
// (localStorage). baniantree.js also keeps a copy in the player's Baniantree account.

import { load, save } from './storage.js';
import { getItem, DEFAULTS } from './cosmetics.js';

/** How many claimed gift ids the wallet remembers (gifts expire after 7 days, 5 a day per sender). */
const CLAIMED_KEEP = 80;

export const XP = {
  played: 10, draw: 5, win: 30, matchWin: 40, champion: 80,
  dailyDone: 20, dailyWin: 60,
};

/** Coins for the same events. levelUp is per level reached: level 2 pays 40, level 5 pays 100. */
export const COINS = {
  played: 8, draw: 3, win: 20, matchWin: 25, champion: 50,
  dailyDone: 10, dailyWin: 30, levelUp: 20,
};

/** Login coins for a streak of `streak` days: 10 on day 1, +5 a day, 40 from day 7. */
export const dailyCoinsFor = (streak) => 10 + 5 * (Math.min(Math.max(streak, 1), 7) - 1);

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
  // Coins: the balance is earned - spent, so two devices can merge by max without minting coins.
  // gifts: items other players gave you (they don't count as spent). claimed: gift ids already paid out.
  wallet: { earned: 0, spent: 0, owned: [], gifts: [], claimed: [], equip: { ...DEFAULTS } },
});

const ownedPrice = (owned) => owned.reduce((a, id) => a + (getItem(id)?.price || 0), 0);
const canWear = (w, id, slot) => {
  const it = getItem(id);
  return !!it && it.slot === slot && (it.price === 0 || w.owned.includes(id) || w.gifts.includes(id));
};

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
  const w = s.wallet;
  if (w && typeof w === 'object') {
    for (const k of ['earned', 'spent']) if (Number.isFinite(w[k]) && w[k] >= 0) out.wallet[k] = Math.floor(w[k]);
    if (Array.isArray(w.owned)) out.wallet.owned = [...new Set(w.owned.filter((id) => getItem(id)?.price > 0))];
    if (Array.isArray(w.gifts)) out.wallet.gifts = [...new Set(w.gifts.filter((id) => getItem(id)?.price > 0))];
    if (Array.isArray(w.claimed)) out.wallet.claimed = w.claimed.filter((id) => typeof id === 'string').slice(-CLAIMED_KEEP);
    // What was bought was paid for, even if an older copy lost track of it.
    out.wallet.spent = Math.max(out.wallet.spent, ownedPrice(out.wallet.owned));
    if (w.equip && typeof w.equip === 'object') {
      for (const slot of Object.keys(DEFAULTS)) if (canWear(out.wallet, w.equip[slot], slot)) out.wallet.equip[slot] = w.equip[slot];
    }
  }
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

/* ------------------------------------------------------------------ coins */

/** Coins you can spend. Never below 0. */
export const coinBalance = (s = state) => Math.max(0, s.wallet.earned - s.wallet.spent);
export const isOwned = (id) => {
  const it = getItem(id);
  return !!it && (it.price === 0 || state.wallet.owned.includes(id) || state.wallet.gifts.includes(id));
};

/** Coins paid out instead when a gifted item is one you already have. */
export const GIFT_DUPLICATE_COINS = 10;

/**
 * Pays out a gift you claimed: { kind: 'coins', amount } or { kind: 'item', item }.
 * Each gift id pays once, even if the claim is repeated or a copy from another device merges in.
 * Returns { coins, item } (what you got) or null when this gift was already paid.
 */
export function receiveGift(giftId, { kind, amount, item }) {
  const w = state.wallet;
  if (!giftId || w.claimed.includes(giftId)) return null;
  w.claimed = [...w.claimed, giftId].slice(-CLAIMED_KEEP);
  let got = { coins: 0, item: null };
  if (kind === 'item' && getItem(item) && !isOwned(item)) { w.gifts.push(item); got = { coins: 0, item }; }
  else if (kind === 'item') got = { coins: earn(GIFT_DUPLICATE_COINS), item: null };
  else got = { coins: earn(Math.min(Math.max(0, amount || 0), 100)), item: null };
  commit();
  return got;
}
export const getEquipped = () => ({ ...state.wallet.equip });

function earn(n) { const c = Math.max(0, Math.floor(n) || 0); state.wallet.earned += c; return c; }

/** Adds coins (e.g. a gift). Returns the new balance. */
export function addCoins(n) { earn(n); commit(); return coinBalance(); }

/**
 * Buys a shop item and puts it on. Returns { ok, reason?, balance }.
 * reason: 'unknown' (no such item), 'owned' (already yours), 'short' (not enough coins).
 */
export function buyItem(id) {
  const it = getItem(id);
  if (!it) return { ok: false, reason: 'unknown', balance: coinBalance() };
  if (isOwned(id)) return { ok: false, reason: 'owned', balance: coinBalance() };
  if (coinBalance() < it.price) return { ok: false, reason: 'short', balance: coinBalance() };
  state.wallet.spent += it.price;
  state.wallet.owned.push(id);
  state.wallet.equip[it.slot] = id;
  commit();
  return { ok: true, balance: coinBalance() };
}

/** Puts on an item you own (or a free one). Returns true when it changed. */
export function equipItem(id) {
  const it = getItem(id);
  if (!it || !isOwned(id) || state.wallet.equip[it.slot] === id) return false;
  state.wallet.equip[it.slot] = id;
  commit();
  return true;
}

/* ------------------------------------------------------------------ XP */

/** Coins for every level between `from` (exclusive) and `to` (inclusive). */
export const levelUpCoins = (from, to) => {
  let c = 0;
  for (let l = from + 1; l <= to; l++) c += COINS.levelUp * l;
  return c;
};

/** Adds XP, plus coins for any level reached. Returns { gained, xp, level, leveledUp, levelCoins }. */
export function addXP(n) {
  const before = levelFor(state.xp);
  state.xp += Math.max(0, Math.round(n));
  const level = levelFor(state.xp);
  const levelCoins = earn(levelUpCoins(before, level));
  commit();
  return { gained: Math.round(n), xp: state.xp, level, leveledUp: level > before, levelCoins };
}

/** Adds coin lines to an XP result: coins (total this time), coinLines, balance. */
function withCoins(r, coinLines) {
  const lines = coinLines.filter((l) => l.coins > 0);
  if (r.levelCoins) lines.push({ label: `Level ${r.level}`, coins: r.levelCoins });
  return { ...r, coinLines: lines, coins: lines.reduce((a, l) => a + l.coins, 0), balance: coinBalance() };
}

/** Once a day: returns { bonus, coins, streak, level, leveledUp } the first time, then null. coins includes level-ups. */
export function claimDailyBonus(today = localDay()) {
  if (state.lastDay === today) return null;
  state.streak = state.lastDay === dayBefore(today) ? state.streak + 1 : 1;
  state.lastDay = today;
  const bonus = dailyBonusFor(state.streak);
  const loginCoins = earn(dailyCoinsFor(state.streak));
  const r = addXP(bonus);
  return { bonus, coins: loginCoins + r.levelCoins, streak: state.streak, level: r.level, leveledUp: r.leveledUp };
}

/**
 * A finished game. Returns the XP gained and a list of { label, xp } lines for the result screen.
 * won: a human on this device (or their team) won. points: BOOST points scored.
 */
export function recordGame({ won = false, draw = false, points = 0, matchWon = false, champion = false } = {}) {
  const lines = [{ label: 'Game played', xp: XP.played, coins: COINS.played }];
  if (won) lines.push({ label: 'BOOST', xp: XP.win + Math.floor(points / 2), coins: COINS.win });
  else if (draw) lines.push({ label: 'Draw', xp: XP.draw, coins: COINS.draw });
  if (matchWon) lines.push({ label: 'Match won', xp: XP.matchWin, coins: COINS.matchWin });
  if (champion) lines.push({ label: 'Champion', xp: XP.champion, coins: COINS.champion });
  state.games++;
  if (won) state.wins++;
  for (const l of lines) earn(l.coins);
  const total = lines.reduce((a, l) => a + l.xp, 0);
  return withCoins({ ...addXP(total), lines }, lines);
}

/** A daily challenge finished. Keeps the best result of the day. */
export function recordDaily(dateKey, { won, rounds, points }) {
  const prev = state.daily.results[dateKey];
  const lines = [];
  if (!prev) lines.push({ label: 'Daily challenge', xp: XP.dailyDone, coins: COINS.dailyDone });
  if (won && !prev?.won) {
    lines.push({ label: 'Daily win', xp: XP.dailyWin, coins: COINS.dailyWin });
    state.daily.streak = state.daily.lastWon === utcDayBefore(dateKey) ? state.daily.streak + 1 : 1;
    state.daily.lastWon = dateKey;
  }
  const better = !prev || (won && (!prev.won || rounds < prev.rounds));
  if (better) state.daily.results[dateKey] = { won: !!won, rounds, points: points || 0, tries: (prev?.tries || 0) + 1 };
  else state.daily.results[dateKey] = { ...prev, tries: (prev.tries || 0) + 1 };
  for (const l of lines) earn(l.coins);
  const total = lines.reduce((a, l) => a + l.xp, 0);
  const r = total ? addXP(total) : (commit(), { gained: 0, xp: state.xp, level: levelFor(state.xp), leveledUp: false, levelCoins: 0 });
  return withCoins({ ...r, lines, best: state.daily.results[dateKey], streak: state.daily.streak }, lines);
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

/**
 * Merges a copy from the cloud: XP and counts by max, days by the later one, records joined.
 * Coins: earned and spent by max, items joined (and spent is at least what they cost), so a
 * purchase on one device is never refunded by an older copy and coins can't go negative.
 */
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
  const w = state.wallet;
  w.earned = Math.max(w.earned, r.wallet.earned);
  w.owned = [...new Set([...w.owned, ...r.wallet.owned])];
  w.gifts = [...new Set([...w.gifts, ...r.wallet.gifts])];
  w.claimed = [...new Set([...w.claimed, ...r.wallet.claimed])].slice(-CLAIMED_KEEP);
  w.spent = Math.max(w.spent, r.wallet.spent, ownedPrice(w.owned));
  for (const slot of Object.keys(DEFAULTS)) {
    if (w.equip[slot] === DEFAULTS[slot] && canWear(w, r.wallet.equip[slot], slot)) w.equip[slot] = r.wallet.equip[slot];
  }
  commit();
}

/** For tests. */
export function _reset(s = null) { state = normalize(s); }
