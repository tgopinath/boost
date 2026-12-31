// Baniantree account (games.baniantreee.com).
// When BOOST runs inside the games site, the SDK (loaded by index.html) awards trophies,
// posts the BOOST points you have won as your best score and keeps a few counters in the
// player's account. On its own the SDK keeps them in this browser. Everything here is
// optional and silent: the game never waits on it.

import { load, save } from './storage.js';
import { getProgress, mergeProgress, onProgress, noteTrophy } from './progress.js';

const sdk = () => window.Baniantree;
const ZERO = { games: 0, wins: 0, points: 0, hardWins: 0, online: 0, onlineWins: 0, hosted: 0, party: 0 };
const C = { ...ZERO };
const stored = load('account', {});
for (const k of Object.keys(ZERO)) if (Number.isFinite(stored?.[k])) C[k] = stored[k];

function award(id, title, emoji) {
  try { noteTrophy(id, title, emoji); } catch (e) {}
  try { sdk()?.trophy(id, title, emoji)?.catch(() => {}); } catch (e) {}
}
/** Awards a trophy (once). Also listed on the Profile screen. */
export const btTrophy = award;
function btScore(n) { try { if (n > 0) sdk()?.score(n)?.catch(() => {}); } catch (e) {} }

/* Global leaderboards (shared Baniantree boards): total BOOST wins, and fewest rounds
   to win today's daily challenge. The SDK keeps a local copy when offline. */
function lbSubmit(board, value, opts) {
  try { if (value > 0) sdk()?.submitScore?.(board, value, opts)?.catch(() => {}); } catch (e) {}
}
/** A won daily challenge: rounds it took, for the day's board (dateKey is the challenge's UTC date). */
export function btDailyWin(dateKey, rounds) { lbSubmit('boost-daily', rounds, { date: dateKey }); }
/** Top scores for the Leaderboards screen, or null if the SDK isn't there (offline / blocked). */
export async function btTopScores(board, opts) {
  try { const bt = sdk(); return bt?.topScores ? await bt.topScores(board, opts) : null; } catch (e) { return null; }
}
export function btLocalBest(board, opts) {
  try { return sdk()?.localBest?.(board, opts) ?? null; } catch (e) { return null; }
}
/** Wins counted for the leaderboard (games won against bots on this device and online). */
export const btWins = () => C.wins;

let cloudReady = false;
let cloudTimer = null;
function cloudSave() {
  if (!cloudReady) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { try { sdk()?.save(btSaveBlob())?.catch(() => {}); } catch (e) {} }, 1500);
}
function persist() { save('account', C); cloudSave(); }

/* Wins also count for your club (src/social.js listens). */
const winListeners = new Set();
/** fn({ online, points }) after every BOOST you win. Returns an unsubscribe function. */
export function onBtWin(fn) { winListeners.add(fn); return () => winListeners.delete(fn); }

/** The save blob kept in the account: counters plus the whole progress (XP, coins, items, dailies). */
export const btSaveBlob = () => ({ v: 1, ...C, p: getProgress() });

/** Merges a save blob from the account (counters and progress by max; nothing earned is lost). */
export function btMergeBlob(d) {
  if (!d || d.v !== 1) return;
  for (const k of Object.keys(ZERO)) if (Number.isFinite(d[k])) C[k] = Math.max(C[k], d[k]);
  save('account', C);
  if (d.p) mergeProgress(d.p);
}

function won({ hard, players, round, points, online = false }) {
  for (const fn of winListeners) { try { fn({ online, points }); } catch (e) {} }
  C.wins++;
  C.points += Math.max(0, points || 0);
  award('first-boost', 'First BOOST', '🃏');
  if (hard) { C.hardWins++; award('hard-boost', 'BOOST on Hard', '🔥'); }
  if (round <= 3) award('lightning', 'Lightning BOOST', '⚡');
  if (players >= 6) award('big-table', 'Big table win', '🎪');
  if (C.wins >= 10) award('ten-boosts', 'Ten BOOSTs', '🔟');
  btScore(C.points);
  lbSubmit('boost-wins', C.wins);
}

/** A finished game on this device. */
export function btLocalResult({ winner, game, level, points, iWon }) {
  try {
    C.games++;
    const humans = game.players.filter((p) => !p.isBot).length;
    if (humans >= 2) { C.party++; award('party', 'Party table', '🎉'); }
    if ((iWon ?? (winner && !winner.isBot)) && humans === 1) won({ hard: level.id === 'hard', players: game.players.length, round: game.round, points });
    persist();
  } catch (e) {}
}

const seenOnline = new Set();
/** A finished online game (called whenever the result screen renders; counted once per game). */
export function btOnlineResult({ key, iWon, isHost, level, players, round, points }) {
  try {
    if (seenOnline.has(key)) return;
    seenOnline.add(key);
    C.games++;
    C.online++;
    award('online', 'Online room played', '🌐');
    if (isHost) { C.hosted++; award('host', 'Room host', '🏠'); }
    if (iWon) { C.onlineWins++; award('online-win', 'Online BOOST', '🏆'); won({ hard: level === 'hard', players, round, points, online: true }); }
    persist();
  } catch (e) {}
}

async function cloudLoad() {
  try {
    const bt = sdk();
    if (!bt) return;
    // Standalone too: post the win count to the global board (only raises it).
    if (!(await bt.ready()).embedded) { lbSubmit('boost-wins', C.wins); return; }
    btMergeBlob(await bt.load());
    cloudReady = true;
    persist();
    btScore(C.points);
    lbSubmit('boost-wins', C.wins);
  } catch (e) {}
}

/** { embedded, player } once the SDK has answered, or null when it isn't loaded. */
export async function btAccount() {
  try { const bt = sdk(); return bt ? await bt.ready() : null; } catch (e) { return null; }
}

export function initBaniantree() {
  onProgress(() => cloudSave());
  try {
    if (sdk()) cloudLoad();
    else document.getElementById('btsdk')?.addEventListener('load', cloudLoad);
  } catch (e) {}
}
