// Leaderboards: the shared Baniantree global boards for BOOST (games.baniantreee.com).
// "BOOST wins" (all time) and "Daily challenge" (fewest rounds to win today's deal).
// Offline, or without the SDK, it shows this device's bests and a friendly note.

import { btAccount, btLocalBest, btTopScores, btWins } from '../baniantree.js';
import { getProgress } from '../progress.js';
import { utcDay } from '../daily.js';
import { esc } from '../util.js';

const SITE = 'https://games.baniantreee.com/games/boost';
const BOARDS = [
  { id: 'boost-wins', label: 'BOOST wins', sub: 'Games won against bots and online, all time.', unit: 'wins' },
  { id: 'boost-daily', label: 'Daily challenge', sub: "Fewest rounds to win today's deal. A new deal starts at midnight UTC.", unit: 'rounds', daily: true },
];
const fmt = (b, v) => `${v.toLocaleString('en-GB')} ${v === 1 ? b.unit.replace(/s$/, '') : b.unit}`;

/** This device's best when the global board can't be reached. */
function deviceBest(b) {
  const sdkBest = btLocalBest(b.id, b.daily ? { period: 'day', date: utcDay() } : { period: 'all' });
  if (sdkBest != null) return sdkBest;
  if (b.daily) { const r = getProgress().daily.results[utcDay()]; return r?.won ? r.rounds : null; }
  return btWins() || null;
}

function avatar(r) {
  if (r.photo) return `<img class="lb-av" src="${esc(r.photo)}" alt="" width="34" height="34" referrerpolicy="no-referrer">`;
  let h = 0; for (const c of r.name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="lb-av" aria-hidden="true" style="background:${r.mine ? 'var(--accent)' : `hsl(${h % 360} 55% 45%)`};color:${r.mine ? 'var(--accent-ink)' : '#fff'}">${esc((r.name.replace(/^Player /, '').trim()[0] || '?').toUpperCase())}</span>`;
}
const row = (r, b) => `<li class="lb-row ${r.mine ? 'mine' : ''}"${r.mine ? ' aria-current="true"' : ''}><span class="lb-pos ${r.rank <= 3 ? 'top' + r.rank : ''}">${r.rank}</span>${avatar(r)}<span class="lb-name">${esc(r.name)}</span>${r.mine ? '<span class="lb-you">you</span>' : ''}<b class="lb-val">${fmt(b, r.value)}</b></li>`;

export function ranksScreen(el, { onBack, board = 'boost-wins' }) {
  let cur = BOARDS.find((b) => b.id === board) || BOARDS[0];
  let seq = 0;
  el.innerHTML = `
  <div class="screen">
    <header class="bar"><button class="icon-btn" data-act="back" aria-label="Back">‹</button><h1>Leaderboards</h1><span class="bar-spacer"></span></header>
    <main class="scroll">
      <p class="hint" id="lb-who">Checking…</p>
      <div class="seg wide" role="group" aria-label="Leaderboard" style="grid-template-columns:repeat(${BOARDS.length},1fr)">
        ${BOARDS.map((b) => `<button type="button" data-board="${b.id}">${esc(b.label)}</button>`).join('')}
      </div>
      <p class="hint" id="lb-sub"></p>
      <div id="lb-list" aria-live="polite"></div>
    </main>
  </div>`;
  const $ = (s) => el.querySelector(s);

  async function load() {
    const my = ++seq;
    el.querySelectorAll('[data-board]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.board === cur.id)));
    $('#lb-sub').textContent = cur.sub;
    $('#lb-list').innerHTML = '<p class="hint center">Loading…</p>';
    const res = navigator.onLine === false ? null
      : await btTopScores(cur.id, cur.daily ? { period: 'day', limit: 50, date: utcDay() } : { period: 'all', limit: 50 });
    if (my !== seq || !el.isConnected) return;
    if (!res || !res.online) {
      const best = deviceBest(cur);
      $('#lb-list').innerHTML = `<section class="panel lb-note"><h2>You're offline</h2>
        ${best != null ? `<p class="lb-big">${fmt(cur, best)}</p><p class="hint center">Your best on this device${cur.daily ? ' today' : ''}.</p>` : ''}
        <p class="hint center">Scores are kept on this device and post to the global board when you're back online.</p>
        <button class="btn btn-small" data-act="retry">Try again</button></section>`;
      return;
    }
    if (!res.entries.length) {
      $('#lb-list').innerHTML = `<section class="panel lb-note"><h2>No scores ${cur.daily ? 'today' : 'yet'}</h2><p class="hint center">${cur.daily ? 'Win the daily challenge' : 'Win a game'} and be first on the board.</p></section>`;
      return;
    }
    const mine = res.entries.some((e) => e.mine);
    const rows = res.entries.map((r) => row(r, cur));
    if (!mine && res.me) rows.push('<li class="lb-gap" aria-hidden="true">⋯</li>', row({ rank: res.me.rank, name: 'You', photo: null, value: res.me.value, mine: true }, cur));
    $('#lb-list').innerHTML = `<ol class="lb-list">${rows.join('')}</ol>`;
  }

  el.onclick = (e) => {
    const t = e.target.closest('[data-act],[data-board]');
    if (!t) return;
    if (t.dataset.board) { cur = BOARDS.find((b) => b.id === t.dataset.board) || cur; load(); }
    else if (t.dataset.act === 'back') onBack();
    else if (t.dataset.act === 'retry') load();
  };
  btAccount().then((a) => {
    const who = $('#lb-who');
    if (!who) return;
    who.innerHTML = a?.embedded
      ? `${a.player?.name ? `Playing as <b>${esc(a.player.name)}</b>. ` : ''}Your wins post to your Baniantree account.${a.player?.guest !== false ? ' Sign in on the games site to show your name.' : ''}`
      : `Your wins post to the global board as a guest from this device. Play on <a href="${SITE}" target="_blank" rel="noopener">games.baniantreee.com</a> and sign in to show your name.`;
  });
  load();
}
