// The play table on one device: one or more humans (pass-and-play) plus bots.

import { BoostGame, canBoost, bestSet } from '../engine/game.js';
import { botPick, REACTION } from '../engine/bots.js';
import { Timers } from '../engine/timers.js';
import { tableHTML, statusText, splashHTML, seatHue } from './table-view.js';
import { openModal, HOW_TO_PLAY } from './modal.js';
import { esc, initial } from '../util.js';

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
    const to = game.nextOf(viewer.id);
    const from = game.prevOf(viewer.id);
    const eligible = canBoost(viewer.hand) && !ended && !handoffId;
    const others = Array.from({ length: n - 1 }, (_, k) => game.players[(viewer.seat + k + 1) % n]).map((p) => ({
      name: p.name, seat: p.seat, ready: !!p.pick, tag: p.isBot ? '' : 'human',
      isTo: p.id === to.id, isFrom: p.id === from.id && from.id !== to.id,
    }));
    el.innerHTML = tableHTML({
      round: game.round,
      subtitle: `${deckLabel} · ${deck.cards.length} cards`,
      others,
      hand: viewer.hand,
      classFor: (c) => cardClass(c, viewer),
      selected,
      pickedId: viewer.pick,
      eligible,
      locked: !!viewer.pick || passing || ended,
      best: bestSet(viewer.hand),
      status: statusText({ ended, passing, eligible, picked: !!viewer.pick, selected, toName: to.name }),
      toName: to.name,
      handLabel: hotSeat ? `Playing as <b>${esc(viewer.name)}</b>` : '',
      overlay: (handoffId ? handoffHTML() : '') +
        (splash ? splashHTML(splash.name, splash.hand[0].title, humans.some((h) => h.id === splash.id)) : ''),
    });
    if (!handoffId) animateIn = false;
  }

  function handoffHTML() {
    const p = game.player(handoffId);
    return `<div class="overlay handoff" role="dialog" aria-label="Pass the device to ${esc(p.name)}">
      <div class="handoff-card">
        <span class="avatar big" style="--h:${seatHue(p.seat)}">${esc(initial(p.name))}</span>
        <h2>Pass to ${esc(p.name)}</h2>
        <p>Only ${esc(p.name)} should look at the screen.</p>
        <button class="btn btn-primary" data-act="reveal">I'm ${esc(p.name)}, show my cards</button>
      </div>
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
