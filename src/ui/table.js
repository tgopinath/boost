// The play table on one device: one or more humans (pass-and-play) plus bots.

import { BoostGame, canBoost, bestSet } from '../engine/game.js';
import { botPick, suggestPass } from '../engine/bots.js';
import { Timers } from '../engine/timers.js';
import { getDifficulty, between } from '../engine/difficulty.js';
import { tableHTML, statusText, splashHTML, drawSplashHTML, seatHue } from './table-view.js';
import { openModal, HOW_TO_PLAY } from './modal.js';
import { esc, initial } from '../util.js';

/** scores: { key: points } so far; scoreKey(name) → key. */
export function startTable(el, { setup, deck, deckLabel, scores = {}, scoreKey = (n) => n, onFinish, onQuit }) {
  const rng = Math.random;
  const level = getDifficulty(setup.difficulty);
  const game = new BoostGame({
    players: setup.players.map((p, i) => ({ id: `p${i}`, name: p.name.trim(), isBot: !!p.isBot })),
    cards: deck.cards,
    rng,
    maxRounds: level.rounds(setup.players.length),
  });
  const pointsOf = (p) => scores[scoreKey(p.name)] || 0;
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
  let turn = null; // Hard mode: { id, t } the running turn clock for the human on screen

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
        timers.add(between(level.reaction, rng), () => declare(p.id));
      } else {
        timers.add(between(level.think, rng) + i * 220, () => {
          if (ended) return;
          game.pick(p.id, botPick(p, rng, level.slip, game.round));
          render();
          maybePass();
        });
      }
    });
    // A human who just got BOOST sees their hand first.
    const first = [...humans].sort((a, b) => Number(canBoost(b.hand)) - Number(canBoost(a.hand)))[0];
    if (hotSeat) askHandoff(first.id);
    else { viewerId = first.id; startTurn(); render(); }
  }

  function askHandoff(id) { timers.pause(); handoffId = id; render(); }
  function acceptHandoff() {
    viewerId = handoffId; handoffId = null; selected = null;
    timers.resume(); startTurn(); render();
  }

  /** Hard mode: the human on screen has a few seconds, then a random card goes for them. */
  function startTurn() {
    stopTurn();
    const p = game.player(viewerId);
    if (!level.turnMs || p.pick || ended) return;
    turn = {
      id: p.id,
      t: timers.add(level.turnMs, () => {
        turn = null;
        if (ended || p.pick || passing || canBoost(p.hand)) return render();
        selected = p.hand[Math.floor(rng() * p.hand.length)].id;
        confirmPass();
      }),
    };
  }
  function stopTurn() { if (turn) timers.cancel(turn.t); turn = null; }
  function turnElapsed() {
    if (!turn) return null;
    const { t } = turn;
    const left = timers.paused ? t.remaining : t.remaining - (performance.now() - t.start);
    return { ms: level.turnMs, elapsed: Math.max(0, Math.min(level.turnMs, level.turnMs - left)), paused: timers.paused };
  }

  function confirmPass() {
    if (!selected || passing || ended) return;
    stopTurn();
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
    if (game.isLastRound) return endInDraw();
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
    turn = null;
    splash = r.player;
    render();
    setTimeout(() => { cleanup(); onFinish({ winner: r.player, game, deck, level }); }, 1700);
  }

  function endInDraw() {
    game.endInDraw();
    ended = true;
    timers.clear();
    turn = null;
    splash = 'draw';
    render();
    setTimeout(() => { cleanup(); onFinish({ winner: null, game, deck, level }); }, 1700);
  }

  let hintId = null;
  function cardClass(c, viewer) {
    const cls = [];
    if (viewer.pick === c.id) cls.push('is-picked', 'is-locked', passing ? 'is-leaving' : '');
    else if (selected === c.id) cls.push('is-picked');
    if (viewer.received === c.id && game.round > 1) cls.push('is-new', animateIn ? 'anim-in' : '');
    if (hintId === c.id && selected !== c.id) cls.push('is-hint');
    return cls.join(' ');
  }

  function render() {
    const viewer = game.player(viewerId);
    const n = game.players.length;
    const to = game.nextOf(viewer.id);
    const from = game.prevOf(viewer.id);
    const eligible = canBoost(viewer.hand) && !ended && !handoffId;
    const lastRound = game.isLastRound;
    hintId = level.hint && !viewer.pick && !eligible && !ended ? suggestPass(viewer) : null;
    const others = Array.from({ length: n - 1 }, (_, k) => game.players[(viewer.seat + k + 1) % n]).map((p) => ({
      name: p.name, seat: p.seat, ready: !!p.pick, tag: p.isBot ? '' : 'human', points: pointsOf(p),
      isTo: p.id === to.id, isFrom: p.id === from.id && from.id !== to.id,
    }));
    el.innerHTML = tableHTML({
      round: game.round,
      maxRounds: game.maxRounds,
      lastRound,
      next: { name: to.name, seat: to.seat, tag: to.isBot ? 'bot' : '', points: pointsOf(to) },
      myPoints: pointsOf(viewer),
      meter: level.meter,
      cue: level.cue,
      timer: turn && turn.id === viewer.id && !viewer.pick && !handoffId ? turnElapsed() : null,
      subtitle: `${deckLabel} · ${deck.cards.length} cards`,
      others,
      hand: viewer.hand,
      classFor: (c) => cardClass(c, viewer),
      selected,
      pickedId: viewer.pick,
      eligible,
      locked: !!viewer.pick || passing || ended,
      best: bestSet(viewer.hand),
      status: hintId && !selected ? `Tip: pass the glowing card to ${to.name}`
        : statusText({ ended, passing, eligible, picked: !!viewer.pick, selected, toName: to.name, cue: level.cue, lastRound }),
      toName: to.name,
      handLabel: hotSeat ? `Playing as <b>${esc(viewer.name)}</b>` : '',
      overlay: (handoffId ? handoffHTML() : '') +
        (splash === 'draw' ? drawSplashHTML()
          : splash ? splashHTML(splash.name, splash.hand[0].title, humans.some((h) => h.id === splash.id)) : ''),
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
