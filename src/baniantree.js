// Baniantree account (games.baniantreee.com).
// When BOOST runs inside the games site, the SDK (loaded by index.html) awards trophies,
// posts the BOOST points you have won as your best score and keeps a few counters in the
// player's account. On its own the SDK keeps them in this browser. Everything here is
// optional and silent: the game never waits on it.

import { load, save } from './storage.js';

const sdk = () => window.Baniantree;
const ZERO = { games: 0, wins: 0, points: 0, hardWins: 0, online: 0, onlineWins: 0, hosted: 0, party: 0 };
const C = { ...ZERO };
const stored = load('account', {});
for (const k of Object.keys(ZERO)) if (Number.isFinite(stored?.[k])) C[k] = stored[k];

function award(id, title, emoji) { try { sdk()?.trophy(id, title, emoji)?.catch(() => {}); } catch (e) {} }
function btScore(n) { try { if (n > 0) sdk()?.score(n)?.catch(() => {}); } catch (e) {} }

let cloudReady = false;
let cloudTimer = null;
function cloudSave() {
  if (!cloudReady) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { try { sdk()?.save({ v: 1, ...C })?.catch(() => {}); } catch (e) {} }, 1500);
}
function persist() { save('account', C); cloudSave(); }

function won({ hard, players, round, points }) {
  C.wins++;
  C.points += Math.max(0, points || 0);
  award('first-boost', 'First BOOST', '🃏');
  if (hard) { C.hardWins++; award('hard-boost', 'BOOST on Hard', '🔥'); }
  if (round <= 3) award('lightning', 'Lightning BOOST', '⚡');
  if (players >= 6) award('big-table', 'Big table win', '🎪');
  if (C.wins >= 10) award('ten-boosts', 'Ten BOOSTs', '🔟');
  btScore(C.points);
}

/** A finished game on this device. */
export function btLocalResult({ winner, game, level, points }) {
  try {
    C.games++;
    const humans = game.players.filter((p) => !p.isBot).length;
    if (humans >= 2) { C.party++; award('party', 'Party table', '🎉'); }
    if (winner && !winner.isBot && humans === 1) won({ hard: level.id === 'hard', players: game.players.length, round: game.round, points });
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
    if (iWon) { C.onlineWins++; award('online-win', 'Online BOOST', '🏆'); won({ hard: level === 'hard', players, round, points }); }
    persist();
  } catch (e) {}
}

async function cloudLoad() {
  try {
    const bt = sdk();
    if (!bt || !(await bt.ready()).embedded) return;
    const d = await bt.load();
    if (d && d.v === 1) for (const k of Object.keys(ZERO)) if (Number.isFinite(d[k])) C[k] = Math.max(C[k], d[k]);
    cloudReady = true;
    persist();
    btScore(C.points);
  } catch (e) {}
}

export function initBaniantree() {
  try {
    if (sdk()) cloudLoad();
    else document.getElementById('btsdk')?.addEventListener('load', cloudLoad);
  } catch (e) {}
}
