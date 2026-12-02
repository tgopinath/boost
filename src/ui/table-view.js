// Table markup shared by local (one device) and online games. Pure: view model in, HTML out.

import { cardHTML, cardBackHTML } from '../cards/render.js';
import { esc, initial } from '../util.js';

export const seatHue = (seat) => seat * 57 + 260;

/** p: { name, seat, isBot, ready, isTo, isFrom, tag } */
export function seatHTML(p) {
  return `<div class="seat ${p.ready ? 'is-ready' : ''} ${p.isTo ? 'is-to' : ''}">
    <span class="avatar" style="--h:${seatHue(p.seat)}">${esc(initial(p.name))}</span>
    <span class="seat-name">${esc(p.name)}${p.tag ? ` <small>${esc(p.tag)}</small>` : ''}</span>
    <span class="mini-hand">${[0, 1, 2, 3].map(() => cardBackHTML('mini')).join('')}</span>
    <span class="seat-status">${p.ready ? 'Ready' : 'Choosing…'}</span>
    ${p.isTo ? '<span class="seat-flag">gets your card</span>' : p.isFrom ? '<span class="seat-flag from">passes to you</span>' : ''}
  </div>`;
}

/**
 * vm: { round, subtitle, others[], hand[], classFor(card), selected, pickedId, eligible, locked,
 *       best, status, toName, handLabel, overlay }
 */
export function tableHTML(vm) {
  return `
  <div class="table ${vm.eligible ? 'is-eligible' : ''}">
    <header class="table-bar">
      <button class="icon-btn" data-act="quit" aria-label="Leave game">✕</button>
      <div class="table-title"><strong>Round ${vm.round}</strong><span>${esc(vm.subtitle)}</span></div>
      <button class="icon-btn" data-act="help" aria-label="How to play">?</button>
    </header>
    <section class="seats" aria-label="Other players">${vm.others.map(seatHTML).join('')}</section>
    <section class="felt">
      <p class="status" aria-live="polite">${esc(vm.status)}</p>
      <div class="meter" role="img" aria-label="${vm.best} of 4 cards match">
        ${[0, 1, 2, 3].map((i) => `<i class="${i < vm.best ? 'on' : ''}"></i>`).join('')}
        <span>${vm.best}/4 match</span>
      </div>
    </section>
    <section class="hand" aria-label="Your cards">
      ${vm.handLabel ? `<div class="hand-name">${vm.handLabel}</div>` : ''}
      <div class="hand-grid">
        ${vm.hand.map((c) => cardHTML(c, {
          as: 'button', className: vm.classFor(c),
          attrs: `type="button" aria-pressed="${vm.selected === c.id || vm.pickedId === c.id}" ${vm.locked ? 'tabindex="-1"' : ''}`,
        })).join('')}
      </div>
    </section>
    <footer class="actions">
      <button class="btn btn-pass" data-act="pass" ${!vm.selected || vm.locked ? 'disabled' : ''}>Pass to ${esc(vm.toName)} →</button>
      <button class="btn-boost ${vm.eligible ? 'is-live' : ''}" data-act="boost" ${vm.eligible ? '' : 'disabled'}
        aria-label="${vm.eligible ? 'Declare BOOST' : 'BOOST: unlocks when all four cards match'}">BOOST</button>
    </footer>
    ${vm.overlay || ''}
  </div>`;
}

export function statusText({ ended, passing, eligible, picked, selected, toName, waitingFor }) {
  if (ended) return '';
  if (passing) return 'Passing cards…';
  if (eligible) return 'All four match. Hit BOOST!';
  if (picked) return waitingFor || 'Waiting for the others…';
  if (selected) return `Tap Pass to send it to ${toName}`;
  return `Pick a card to pass to ${toName}`;
}

export function splashHTML(name, title, mine) {
  return `<div class="overlay splash ${mine ? 'win' : 'lose'}" role="alert">
    <div class="splash-word">BOOST!</div>
    <p>${esc(name)} collected four <b>${esc(title)}</b></p>
  </div>`;
}
