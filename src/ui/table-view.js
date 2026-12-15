// Table markup shared by local (one device) and online games. Pure: view model in, HTML out.

import { cardHTML, cardBackHTML } from '../cards/render.js';
import { esc, initial } from '../util.js';
import { getSpecial } from '../engine/specials.js';
import { TEAM_NAMES, TEAM_ICONS } from '../engine/rules.js';

export const seatHue = (seat) => seat * 57 + 260;

const pts = (n) => `<span class="pts" aria-label="${n} points">★ ${n}</span>`;

/** A team badge, e.g. "☀️ Sun". */
export const teamBadgeHTML = (team, partner = false) => (team == null ? ''
  : `<span class="team-badge t${team}">${TEAM_ICONS[team]} ${partner ? 'Partner' : TEAM_NAMES[team]}</span>`);

/** p: { name, seat, isBot, ready, isTo, isFrom, tag, points, size, team, partner, action, frozen } */
export function seatHTML(p) {
  const sp = getSpecial(p.action);
  return `<div class="seat ${p.ready ? 'is-ready' : ''} ${p.isTo ? 'is-to' : ''} ${p.frozen ? 'is-frozen' : ''} ${p.team != null ? `team-${p.team}` : ''}">
    <span class="avatar" style="--h:${seatHue(p.seat)}">${esc(initial(p.name))}</span>
    <span class="seat-name">${esc(p.name)}${p.tag ? ` <small>${esc(p.tag)}</small>` : ''}</span>
    ${teamBadgeHTML(p.team, p.partner)}
    ${p.points != null ? pts(p.points) : ''}
    <span class="mini-hand">${Array.from({ length: p.size || 4 }, () => cardBackHTML('mini')).join('')}${sp ? `<span class="mini-special" title="${esc(sp.label)}">${sp.icon}</span>` : ''}</span>
    ${p.frozen ? '<span class="seat-frozen" aria-label="Frozen">❄️</span>' : ''}
    <span class="seat-status">${p.ready ? 'Ready' : 'Choosing…'}</span>
    ${p.isTo ? '<span class="seat-flag">gets your card</span>' : p.isFrom ? '<span class="seat-flag from">passes to you</span>' : ''}
  </div>`;
}

/** "Round 3 of 14 · 12 left", or "Last round" when no more passes are coming. */
export function roundsHTML(round, maxRounds) {
  if (!maxRounds) return '';
  const left = Math.max(0, maxRounds - round + 1);
  const last = left <= 1;
  const low = !last && left <= 3;
  return `<div class="rounds ${last ? 'is-last' : low ? 'is-low' : ''}" role="status">
    <span class="rounds-bar" aria-hidden="true"><i style="width:${Math.min(100, (round / maxRounds) * 100)}%"></i></span>
    <span class="rounds-text">${last ? '<b>Last round</b> · no BOOST means a draw'
      : `<b>${left} rounds left</b> · round ${round} of ${maxRounds}`}</span>
  </div>`;
}

/** The player your card goes to, big enough to see at a glance. next: { name, seat, tag, points } */
function nextHTML(next, lastRound) {
  if (!next) return '';
  return `<div class="next-up" aria-label="${lastRound ? 'Next to your left' : 'Your card goes to'} ${esc(next.name)}">
    <span class="next-arrow" aria-hidden="true">→</span>
    <span class="avatar next-avatar" style="--h:${seatHue(next.seat)}">${esc(initial(next.name))}</span>
    <span class="next-text">
      <small>${lastRound ? 'Next to your left' : 'Your card goes to'}</small>
      <strong>${esc(next.name)}</strong>
      ${next.tag || next.points != null ? `<em>${next.tag ? esc(next.tag) : ''}${next.tag && next.points != null ? ' · ' : ''}${next.points != null ? `★ ${next.points}` : ''}</em>` : ''}
    </span>
  </div>`;
}

/** Hard mode's turn clock. Restarts cleanly on re-render: the bar starts part-way through. */
function timerHTML(t) {
  if (!t) return '';
  const left = Math.max(0, t.ms - t.elapsed);
  return `<div class="turn-timer" role="timer" aria-label="${Math.ceil(left / 1000)} seconds to pick">
    <i style="--dur:${t.ms}ms; --skip:-${t.elapsed}ms; ${t.paused ? 'animation-play-state:paused' : ''}"></i></div>`;
}

/**
 * vm: { round, maxRounds, subtitle, others[], hand[], classFor(card), selected, pickedId, eligible,
 *       locked, best, status, toName, next, lastRound, handLabel, myPoints, meter, cue, timer, overlay }
 */
export function tableHTML(vm) {
  const meter = vm.meter !== false;
  const cue = vm.cue !== false;
  const size = vm.size || vm.hand.length || 4;
  const sp = getSpecial(vm.special);
  const armed = sp && vm.armed;
  const passLabel = vm.lastRound ? 'Finish round'
    : armed && sp.id === 'skip' ? 'Sit out ⏭️'
    : armed && sp.id === 'swap' ? `Swap with ${esc(vm.toName)} 🔀`
    : armed && sp.id === 'freeze' ? `Pass + freeze ❄️`
    : `Pass to ${esc(vm.toName)} →`;
  const canPass = (vm.selected || (armed && sp.id === 'skip')) && !vm.locked;
  return `
  <div class="table ${vm.eligible && cue ? 'is-eligible' : ''} ${vm.frozen ? 'is-frozen' : ''}">
    <header class="table-bar">
      <button class="icon-btn" data-act="quit" aria-label="Leave game">✕</button>
      <div class="table-title"><strong>Round ${vm.round}${vm.maxRounds ? ` / ${vm.maxRounds}` : ''}</strong><span>${esc(vm.subtitle)}</span></div>
      <button class="icon-btn" data-act="help" aria-label="How to play">?</button>
    </header>
    <section class="seats" aria-label="Other players">${vm.others.map(seatHTML).join('')}</section>
    <section class="felt">
      ${roundsHTML(vm.round, vm.maxRounds)}
      ${nextHTML(vm.next, vm.lastRound)}
      <p class="status" aria-live="polite">${esc(vm.status)}</p>
      ${timerHTML(vm.timer)}
      ${vm.events?.length ? `<p class="events">${vm.events.map(esc).join('<br>')}</p>` : ''}
      ${meter ? `<div class="meter" role="img" aria-label="${vm.best} of ${size} cards match">
        ${Array.from({ length: size }, (_, i) => `<i class="${i < vm.best ? 'on' : ''}"></i>`).join('')}
        <span>${vm.best}/${size} match</span>
      </div>` : ''}
    </section>
    <section class="hand" aria-label="Your cards">
      ${vm.handLabel || vm.myPoints != null ? `<div class="hand-name">${vm.handLabel || 'Your cards'}${vm.teamLine ? ` · ${vm.teamLine}` : ''}${vm.myPoints != null ? ` ${pts(vm.myPoints)}` : ''}</div>` : ''}
      ${sp && !vm.lastRound ? `<button type="button" class="special ${armed ? 'is-armed' : ''}" data-act="special" aria-pressed="${!!armed}" ${vm.locked ? 'disabled' : ''}>
        <span class="special-icon" aria-hidden="true">${sp.icon}</span>
        <span class="special-text"><b>${esc(sp.label)}</b> ${armed ? '· on' : '· tap to use'}<small>${esc(sp.blurb)}</small></span>
      </button>` : ''}
      <div class="hand-grid" style="--n:${size}">
        ${vm.hand.map((c) => cardHTML(c, {
          as: 'button', className: vm.classFor(c),
          attrs: `type="button" aria-pressed="${vm.selected === c.id || vm.pickedId === c.id}" ${vm.locked ? 'tabindex="-1"' : ''}`,
        })).join('')}
      </div>
    </section>
    <footer class="actions">
      <button class="btn btn-pass" data-act="pass" ${canPass ? '' : 'disabled'}>${passLabel}</button>
      <button class="btn-boost ${vm.eligible && cue ? 'is-live' : ''}" data-act="boost" ${vm.eligible ? '' : 'disabled'}
        aria-label="${vm.eligible ? 'Declare BOOST' : 'BOOST: unlocks when all four cards match'}">BOOST</button>
    </footer>
    ${vm.overlay || ''}
  </div>`;
}

export function statusText({ ended, passing, eligible, picked, selected, toName, waitingFor, cue = true, lastRound = false, frozen = false }) {
  if (ended) return '';
  if (passing) return 'Passing cards…';
  if (frozen && !picked) return 'Frozen ❄️ No BOOST for you this round. Pick a card to pass.';
  if (eligible && cue) return 'All four match. Hit BOOST!';
  if (picked) return waitingFor || 'Waiting for the others…';
  if (lastRound) return selected ? 'Tap Finish round to end the game' : 'Last chance: BOOST, or pick a card to finish';
  if (selected) return `Tap Pass to send it to ${toName}`;
  return `Pick a card to pass to ${toName}`;
}

export function drawSplashHTML() {
  return `<div class="overlay splash lose" role="alert">
    <div class="splash-word">TIME!</div>
    <p>Out of rounds. Nobody got BOOST, so it's a draw.</p>
  </div>`;
}

/** rows: [{ name, points, gained, me }] sorted high to low. */
export function scoreboardHTML(rows, { title = 'Points', resettable = false, note = '' } = {}) {
  if (!rows.length) return '';
  return `<section class="scoreboard"><div class="panel-head"><h2>${esc(title)}</h2>
      ${resettable ? '<button class="btn btn-small btn-ghost" data-act="reset-scores">Reset</button>' : ''}</div>
    ${note ? `<p class="hint">${note}</p>` : ''}
    <ol>${rows.map((r, i) => `<li class="${r.gained ? 'is-gain' : ''}">
      <span class="rank">${i + 1}</span><span class="sb-name">${esc(r.name)}${r.me ? ' <small>you</small>' : ''}</span>
      ${r.gained ? `<span class="gain">+${r.gained}</span>` : ''}<b>${r.points}</b></li>`).join('')}</ol>
  </section>`;
}

export function splashHTML(name, title, mine) {
  return `<div class="overlay splash ${mine ? 'win' : 'lose'}" role="alert">
    <div class="splash-word">BOOST!</div>
    <p>${esc(name)} collected four <b>${esc(title)}</b></p>
  </div>`;
}
