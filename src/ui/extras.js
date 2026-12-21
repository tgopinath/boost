// Small shared views: XP and coin lines, level bar, coin chip, toasts, confetti, and tournament standings.

import { esc } from '../util.js';
import { levelProgress } from '../progress.js';
import { roundName } from '../engine/tournament.js';

export const confettiHTML = () => `<div class="confetti" aria-hidden="true">${Array.from({ length: 36 }, (_, i) =>
  `<i style="--x:${(i * 37) % 100};--d:${(i % 7) * 0.12}s;--h:${(i * 47) % 360}"></i>`).join('')}</div>`;

/** A gold coin drawn in CSS (the emoji font has no coin). */
export const coinIcon = (cls = '') => `<i class="coin ${cls}" aria-hidden="true"></i>`;

/** The wallet chip: coin balance, opens the shop. */
export const coinChipHTML = (balance, act = 'shop') =>
  `<button class="coin-chip" data-act="${act}" aria-label="${balance} coins. Open the shop">${coinIcon()}<b>${balance}</b></button>`;

/** A level chip with a thin XP bar. */
export function levelChipHTML(xp, { streak = 0, act = 'profile' } = {}) {
  const lp = levelProgress(xp);
  return `<button class="level-chip" data-act="${act}" aria-label="Level ${lp.level}, ${lp.into} of ${lp.span} XP. Open profile">
    <span class="lv my-frame">Lv ${lp.level}</span>
    <span class="xpbar" aria-hidden="true"><i style="width:${lp.pct}%"></i></span>
    ${streak > 1 ? `<span class="streak" aria-label="${streak} day streak">🔥 ${streak}</span>` : ''}
  </button>`;
}

/**
 * XP and coins earned on a result screen.
 * r: { lines:[{label,xp}], level, leveledUp, xp, coins?, coinLines?:[{label,coins}], balance? }
 */
export function xpHTML(r, { shop = true } = {}) {
  if (!r || !r.lines?.length) return '';
  const total = r.lines.reduce((a, l) => a + l.xp, 0);
  const lp = levelProgress(r.xp);
  const coins = r.coins || 0;
  return `<section class="xp-card ${r.leveledUp ? 'is-up' : ''}" aria-label="XP and coins earned">
    <div class="xp-head"><b>+${total} XP</b>${r.leveledUp ? `<span class="lvl-up">Level ${r.level}!</span>` : `<span>Level ${lp.level}</span>`}</div>
    <div class="xpbar big" aria-hidden="true"><i style="width:${lp.pct}%"></i></div>
    <p class="hint">${r.lines.map((l) => `${esc(l.label)} +${l.xp}`).join(' · ')}</p>
    ${coins ? `<div class="coin-line">
      <span class="coin-gain">${coinIcon()}<b>+${coins}</b> coins</span>
      ${shop ? `<button type="button" class="coin-chip" data-act="shop" aria-label="${r.balance} coins. Open the shop">${coinIcon('sm')}<b>${r.balance}</b> · Shop</button>`
        : `<span class="coin-chip static" aria-label="${r.balance} coins">${coinIcon('sm')}<b>${r.balance}</b></span>`}
    </div>
    <p class="hint">${(r.coinLines || []).map((l) => `${esc(l.label)} +${l.coins}`).join(' · ')}</p>` : ''}
  </section>`;
}

let toastTimer = null;
export function toast(html, ms = 3200) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.innerHTML = html;
  el.classList.remove('is-out');
  el.classList.add('is-in');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.add('is-out'); el.classList.remove('is-in'); }, ms);
}

const nameOf = (t, key) => t.entrants[key]?.name || '—';

/** Series standings. meKeys: keys that are "you" (or your team). */
export function seriesHTML(t, meKeys = []) {
  const rows = t.order.map((k) => ({ k, name: nameOf(t, k), wins: t.wins[k] || 0 }))
    .sort((a, b) => b.wins - a.wins);
  return `<section class="tourney" aria-label="Series">
    <div class="panel-head"><h2>${t.champion ? 'Series won' : `Series · first to ${t.need}`}</h2><span class="count">Game ${t.played + (t.champion ? 0 : 1)}</span></div>
    <ol class="series-rows">${rows.map((r) => `<li class="${t.champion === r.k ? 'is-champ' : ''} ${meKeys.includes(r.k) ? 'is-me' : ''}">
      <span class="sb-name">${esc(r.name)}${meKeys.includes(r.k) ? ' <small>you</small>' : ''}</span>
      <span class="pips" aria-label="${r.wins} wins">${Array.from({ length: t.need }, (_, i) => `<i class="${i < r.wins ? 'on' : ''}"></i>`).join('')}</span>
    </li>`).join('')}</ol>
  </section>`;
}

/** Knockout bracket. current: { r, m } of the match being played now. */
export function bracketHTML(t, { meKeys = [], current = null } = {}) {
  const slot = (key, m) => {
    if (!key) return `<span class="slot-name tbd">${m.bye ? 'Bye' : '…'}</span>`;
    const cls = [m.winner === key ? 'won' : m.winner ? 'lost' : '', meKeys.includes(key) ? 'me' : ''].join(' ');
    return `<span class="slot-name ${cls}">${esc(nameOf(t, key))}${t.entrants[key]?.isBot ? ' <small>bot</small>' : ''}</span>`;
  };
  return `<section class="tourney" aria-label="Knockout bracket">
    <div class="panel-head"><h2>${t.champion ? 'Knockout won' : 'Knockout'}</h2>
      ${t.champion ? `<span class="champ">🏆 ${esc(nameOf(t, t.champion))}</span>` : ''}</div>
    <div class="bracket" style="--cols:${t.rounds.length}">
      ${t.rounds.map((round, r) => `<div class="b-round"><h3>${roundName(t, r)}</h3>
        ${round.matches.map((m, i) => `<div class="b-match ${current && current.r === r && current.m === i ? 'is-live' : ''} ${m.winner ? 'is-done' : ''}">
          ${slot(m.a, m)}${slot(m.b, m)}</div>`).join('')}</div>`).join('')}
    </div>
  </section>`;
}

export const tourneyHTML = (t, opts = {}) => (!t ? '' : t.kind === 'series' ? seriesHTML(t, opts.meKeys) : bracketHTML(t, opts));
