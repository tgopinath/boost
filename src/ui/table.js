// The play table: one or more humans on this device (pass-and-play) plus bots.

import { cardHTML, cardBackHTML } from '../cards/render.js';
import { BoostGame, canBoost, bestSet } from '../engine/game.js';
import { botPick, REACTION } from '../engine/bots.js';
import { openModal, HOW_TO_PLAY } from './modal.js';
import { esc, initial } from '../util.js';

/** setTimeout that can be paused while a hand-off screen hides the table. */
class Timers {
  constructor() { this.items = new Set(); this.paused = false; }
  add(ms, fn) {
    const t = { fn, remaining: ms, id: null, start: 0 };
    this.items.add(t);
    if (!this.paused) this.run(t);
  }
  run(t) {
    t.start = performance.now();
    t.id = setTimeout(() => { this.items.delete(t); t.fn(); }, t.remaining);
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    for (const t of this.items) {
      clearTimeout(t.id);
      t.remaining = Math.max(0, t.remaining - (performance.now() - t.start));
    }
  }
  resume() {
    if (!this.paused) return;
    this.paused = false;
    for (const t of this.items) this.run(t);
  }
  clear() { for (const t of this.items) clearTimeout(t.id); this.items.clear(); }
}

export function startTable(el, { setup, deck, deckLabel, onFinish, onQuit }) {
  const rng = Math.random;
  const game = new BoostGame({
    players: setup.players.map((p, i) => ({ id: `p${i}`, name: p.name.trim(), isBot: !!p.isBot })),
    cards: deck.cards,
    rng,
  });
  const humans = game.players.filter((p) => !p.isBot);
  const hotSeat = humans.length > 1;
  const timers = new Timers();
  let viewerId = humans[0].id;
  let handoffId = null;
  let selected = null;
  let passing = false;
  let ended = false;
  let splash = null;
  let animateIn = false;

  const onVisibility = () => {
    if (document.hidden) timers.pause();
    else if (!handoffId) timers.resume();
  };
  document.addEventListener('visibilitychange', onVisibility);
  const cleanup = () => {
    timers.clear();
    document.removeEventListener('visibilitychange', onVisibility);
    el.removeEventListener('click', onClick);
  };

  function beginPhase(firstDeal = false) {
    selected = null;
    animateIn = !firstDeal;
    game.players.filter((p) => p.isBot).forEach((p, i) => {
      if (canBoost(p.hand)) {
        const [a, b] = REACTION[setup.speed] || REACTION.normal;
        timers.add(a + rng() * (b - a), () => declare(p.id));
      } else {
        timers.add(500 + i * 260 + rng() * 600, () => {
          if (ended) return;
          game.pick(p.id, botPick(p, rng, setup.speed, game.round));
          render();
          maybePass();
        });
      }
    });
    // A human who just got BOOST sees their hand first.
    const first = [...humans].sort((a, b) => Number(canBoost(b.hand)) - Number(canBoost(a.hand)))[0];
    if (hotSeat) askHandoff(first.id);
    else { viewerId = first.id; render(); }
  }

  function askHandoff(id) { timers.pause(); handoffId = id; render(); }
  function acceptHandoff() {
    viewerId = handoffId; handoffId = null; selected = null;
    timers.resume(); render();
  }

  function confirmPass() {
    if (!selected || passing || ended) return;
    game.pick(viewerId, selected);
    selected = null;
    animateIn = false;
    const next = humans.find((h) => !h.pick);
    if (next && hotSeat) askHandoff(next.id);
    else render();
    maybePass();
  }

  function maybePass() {
    if (passing || ended || !game.allPicked) return;
    passing = true;
    render();
    setTimeout(() => {
      if (ended) return;
      game.pass();
      passing = false;
      beginPhase();
    }, 520);
  }

  function declare(id) {
    if (ended) return;
    const r = game.declare(id);
    if (!r.ok) return;
    ended = true;
    timers.clear();
    splash = r.player;
    render();
    setTimeout(() => { cleanup(); onFinish({ winner: r.player, game, deck }); }, 1700);
  }

  function seatHTML(p, isTo, isFrom) {
    return `<div class="seat ${p.pick ? 'is-ready' : ''} ${isTo ? 'is-to' : ''}">
      <span class="avatar" style="--h:${p.seat * 57 + 260}">${esc(initial(p.name))}</span>
      <span class="seat-name">${esc(p.name)}${p.isBot ? '' : ' <small>human</small>'}</span>
      <span class="mini-hand">${[0, 1, 2, 3].map(() => cardBackHTML('mini')).join('')}</span>
      <span class="seat-status">${p.pick ? 'Ready' : 'Choosing…'}</span>
      ${isTo ? '<span class="seat-flag">gets your card</span>' : isFrom ? '<span class="seat-flag from">passes to you</span>' : ''}
    </div>`;
  }

  function cardClass(c, viewer) {
    const cls = [];
    if (viewer.pick === c.id) cls.push('is-picked', 'is-locked', passing ? 'is-leaving' : '');
    else if (selected === c.id) cls.push('is-picked');
    if (viewer.received === c.id && game.round > 1) cls.push('is-new', animateIn ? 'anim-in' : '');
    return cls.join(' ');
  }

  function render() {
    const viewer = game.player(viewerId);
    const n = game.players.length;
    const others = Array.from({ length: n - 1 }, (_, k) => game.players[(viewer.seat + k + 1) % n]);
    const to = game.nextOf(viewer.id);
    const from = game.prevOf(viewer.id);
    const eligible = canBoost(viewer.hand) && !ended && !handoffId;
    const locked = !!viewer.pick || passing || ended;
    const best = bestSet(viewer.hand);
    const status = ended ? ''
      : passing ? 'Passing cards…'
      : eligible ? 'All four match. Hit BOOST!'
      : viewer.pick ? 'Waiting for the others…'
      : selected ? `Tap Pass to send it to ${to.name}`
      : `Pick a card to pass to ${to.name}`;

    el.innerHTML = `
    <div class="table ${eligible ? 'is-eligible' : ''}">
      <header class="table-bar">
        <button class="icon-btn" data-act="quit" aria-label="Leave game">✕</button>
        <div class="table-title"><strong>Round ${game.round}</strong><span>${esc(deckLabel)} · ${deck.cards.length} cards</span></div>
        <button class="icon-btn" data-act="help" aria-label="How to play">?</button>
      </header>
      <section class="seats" aria-label="Other players">
        ${others.map((p) => seatHTML(p, p.id === to.id, p.id === from.id && from.id !== to.id)).join('')}
      </section>
      <section class="felt">
        <p class="status" aria-live="polite">${esc(status)}</p>
        <div class="meter" role="img" aria-label="${best} of 4 cards match">
          ${[0, 1, 2, 3].map((i) => `<i class="${i < best ? 'on' : ''}"></i>`).join('')}
          <span>${best}/4 match</span>
        </div>
      </section>
      <section class="hand" aria-label="${esc(viewer.name)}'s cards">
        ${hotSeat ? `<div class="hand-name">Playing as <b>${esc(viewer.name)}</b></div>` : ''}
        <div class="hand-grid">
          ${viewer.hand.map((c) => cardHTML(c, {
            as: 'button', className: cardClass(c, viewer),
            attrs: `type="button" aria-pressed="${selected === c.id || viewer.pick === c.id}" ${locked ? 'tabindex="-1"' : ''}`,
          })).join('')}
        </div>
      </section>
      <footer class="actions">
        <button class="btn btn-pass" data-act="pass" ${!selected || locked ? 'disabled' : ''}>Pass to ${esc(to.name)} →</button>
        <button class="btn-boost ${eligible ? 'is-live' : ''}" data-act="boost" ${eligible ? '' : 'disabled'}
          aria-label="${eligible ? 'Declare BOOST' : 'BOOST: unlocks when all four cards match'}">BOOST</button>
      </footer>
      ${handoffId ? handoffHTML() : ''}
      ${splash ? splashHTML() : ''}
    </div>`;
    if (!handoffId) animateIn = false;
  }

  function handoffHTML() {
    const p = game.player(handoffId);
    return `<div class="overlay handoff" role="dialog" aria-label="Pass the device to ${esc(p.name)}">
      <div class="handoff-card">
        <span class="avatar big" style="--h:${p.seat * 57 + 260}">${esc(initial(p.name))}</span>
        <h2>Pass to ${esc(p.name)}</h2>
        <p>Only ${esc(p.name)} should look at the screen.</p>
        <button class="btn btn-primary" data-act="reveal">I'm ${esc(p.name)}, show my cards</button>
      </div>
    </div>`;
  }

  function splashHTML() {
    const mine = humans.some((h) => h.id === splash.id);
    return `<div class="overlay splash ${mine ? 'win' : 'lose'}" role="alert">
      <div class="splash-word">BOOST!</div>
      <p>${esc(splash.name)} collected four <b>${esc(splash.hand[0].title)}</b></p>
    </div>`;
  }

  function onClick(e) {
    const card = e.target.closest('.hand [data-card-id]');
    if (card) {
      const viewer = game.player(viewerId);
      if (viewer.pick || passing || ended || handoffId) return;
      const id = card.dataset.cardId;
      selected = selected === id ? null : id;
      render();
      el.querySelector(`[data-card-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'pass') confirmPass();
    else if (act === 'boost') { if (!handoffId) declare(viewerId); }
    else if (act === 'reveal') acceptHandoff();
    else if (act === 'help') openModal({ title: 'How to play', body: HOW_TO_PLAY });
    else if (act === 'quit') {
      if (confirm('Leave this game? Nobody wins this round.')) { ended = true; cleanup(); onQuit(); }
    }
  }

  el.addEventListener('click', onClick);
  beginPhase(true);
}
