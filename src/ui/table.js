// The play table on one device: one or more humans (pass-and-play) plus bots.

import { BoostGame, bestSet } from '../engine/game.js';
import { botMove, suggestPass } from '../engine/bots.js';
import { Timers } from '../engine/timers.js';
import { getDifficulty, between } from '../engine/difficulty.js';
import { normalizeRules, roundsFor, visibleClockMs, teamOf, partnerSeat, TEAM_NAMES, TEAM_ICONS } from '../engine/rules.js';
import { eventText } from '../engine/specials.js';
import { tableHTML, statusText, splashHTML, drawSplashHTML, seatHue } from './table-view.js';
import { openModal, HOW_TO_PLAY } from './modal.js';
import { esc, initial } from '../util.js';

/**
 * pointsOf(player) → points to show on the table. teams: 2v2 (seats 0+2 against 1+3).
 * rng: seeded for the daily challenge. title: replaces the deck line under the round.
 */
export function startTable(el, {
  setup, deck, deckLabel, rules: rawRules, pointsOf = () => null, teams = false, rng = Math.random, title = '',
  onFinish, onQuit,
}) {
  const rules = normalizeRules(rawRules);
  const level = getDifficulty(setup.difficulty);
  const n = setup.players.length;
  const game = new BoostGame({
    players: setup.players.map((p, i) => ({ id: `p${i}`, name: p.name.trim(), isBot: !!p.isBot })),
    cards: deck.cards,
    rng,
    maxRounds: roundsFor(level, n, rules),
    handSize: rules.handSize,
    specials: rules.specials,
  });
  const clockMs = visibleClockMs(level, rules, false);
  const humans = game.players.filter((p) => !p.isBot);
  const hotSeat = humans.length > 1;
  const timers = new Timers();
  let viewerId = humans[0].id;
  let handoffId = null;
  let selected = null;
  let armed = false;
  let passing = false;
  let ended = false;
  let splash = null;
  let animateIn = false;
  let turn = null; // the running turn clock for the human on screen: { id, t }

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
    armed = false;
    animateIn = !firstDeal;
    game.players.filter((p) => p.isBot).forEach((p, i) => {
      if (game.canBoostNow(p)) {
        timers.add(between(level.reaction, rng), () => declare(p.id));
      } else {
        timers.add(between(level.think, rng) + i * 220, () => {
          if (ended) return;
          const move = botMove(p, game, rng, level.slip);
          game.pick(p.id, move.cardId, move.useAction);
          render();
          maybePass();
        });
      }
    });
    // A human who just got BOOST sees their hand first.
    const first = [...humans].sort((a, b) => Number(game.canBoostNow(b)) - Number(game.canBoostNow(a)))[0];
    if (hotSeat) askHandoff(first.id);
    else { viewerId = first.id; startTurn(); render(); }
  }

  function askHandoff(id) { timers.pause(); handoffId = id; render(); }
  function acceptHandoff() {
    viewerId = handoffId; handoffId = null; selected = null; armed = false;
    timers.resume(); startTurn(); render();
  }

  /** With a turn clock, the human on screen has a few seconds, then a random card goes for them. */
  function startTurn() {
    stopTurn();
    const p = game.player(viewerId);
    if (!clockMs || p.pick || ended) return;
    turn = {
      id: p.id,
      t: timers.add(clockMs, () => {
        turn = null;
        if (ended || p.pick || passing || game.canBoostNow(p)) return render();
        selected = p.hand[Math.floor(rng() * p.hand.length)].id;
        armed = false;
        confirmPass();
      }),
    };
  }
  function stopTurn() { if (turn) timers.cancel(turn.t); turn = null; }
  function turnElapsed() {
    if (!turn) return null;
    const { t } = turn;
    const left = timers.paused ? t.remaining : t.remaining - (performance.now() - t.start);
    return { ms: clockMs, elapsed: Math.max(0, Math.min(clockMs, clockMs - left)), paused: timers.paused };
  }

  function confirmPass() {
    if (passing || ended) return;
    const viewer = game.player(viewerId);
    const skip = armed && viewer.action === 'skip';
    if (!selected && !skip) return;
    stopTurn();
    game.pick(viewerId, selected, armed);
    selected = null;
    armed = false;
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
    setTimeout(() => { cleanup(); onFinish({ winner: r.player, game, deck, level, rules }); }, 1700);
  }

  function endInDraw() {
    game.endInDraw();
    ended = true;
    timers.clear();
    turn = null;
    splash = 'draw';
    render();
    setTimeout(() => { cleanup(); onFinish({ winner: null, game, deck, level, rules }); }, 1700);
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
    const to = game.nextOf(viewer.id);
    const from = game.prevOf(viewer.id);
    const frozen = game.isFrozen(viewer) && !ended;
    const eligible = game.canBoostNow(viewer) && !ended && !handoffId;
    const lastRound = game.isLastRound;
    const tm = (p) => (teams ? teamOf(p.seat) : null);
    hintId = level.hint && !viewer.pick && !eligible && !ended ? suggestPass(viewer) : null;
    const others = Array.from({ length: n - 1 }, (_, k) => game.players[(viewer.seat + k + 1) % n]).map((p) => ({
      name: p.name, seat: p.seat, ready: !!p.pick, tag: p.isBot ? '' : 'human', points: pointsOf(p),
      isTo: p.id === to.id, isFrom: p.id === from.id && from.id !== to.id,
      size: rules.handSize, team: tm(p), partner: teams && p.seat === partnerSeat(viewer.seat),
      action: p.action, frozen: game.isFrozen(p),
    }));
    const nameOf = (id) => game.player(id)?.name || '';
    const events = game.round > 1 ? game.events.map((e) => eventText(e, viewer.id, nameOf)) : [];
    el.innerHTML = tableHTML({
      round: game.round,
      maxRounds: game.maxRounds,
      lastRound,
      next: { name: to.name, seat: to.seat, tag: to.isBot ? 'bot' : '', points: pointsOf(to) },
      myPoints: pointsOf(viewer),
      meter: level.meter,
      cue: level.cue,
      timer: turn && turn.id === viewer.id && !viewer.pick && !handoffId ? turnElapsed() : null,
      subtitle: title || `${deckLabel} · ${deck.cards.length} cards`,
      others,
      hand: viewer.hand,
      size: rules.handSize,
      classFor: (c) => cardClass(c, viewer),
      selected,
      pickedId: viewer.pick,
      eligible,
      frozen,
      special: viewer.pick ? null : viewer.action,
      armed,
      events,
      teamLine: teams ? `${TEAM_ICONS[teamOf(viewer.seat)]} Team ${TEAM_NAMES[teamOf(viewer.seat)]} with ${esc(game.players[partnerSeat(viewer.seat)].name)}` : '',
      locked: !!viewer.pick || passing || ended,
      best: bestSet(viewer.hand),
      status: hintId && !selected && !frozen ? `Tip: pass the glowing card to ${to.name}`
        : statusText({ ended, passing, eligible, picked: !!viewer.pick, selected, toName: to.name, cue: level.cue, lastRound, frozen }),
      toName: to.name,
      handLabel: hotSeat ? `Playing as <b>${esc(viewer.name)}</b>` : '',
      overlay: (handoffId ? handoffHTML() : '') +
        (splash === 'draw' ? drawSplashHTML()
          : splash ? splashHTML(splash.name, splash.hand[0].title, humans.some((h) => h.id === splash.id)
            || (teams && humans.some((h) => teamOf(h.seat) === teamOf(splash.seat)))) : ''),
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
    else if (act === 'special') {
      const viewer = game.player(viewerId);
      if (!viewer.pick && viewer.action && !passing && !ended) { armed = !armed; render(); }
    } else if (act === 'boost') { if (!handoffId) declare(viewerId); }
    else if (act === 'reveal') acceptHandoff();
    else if (act === 'help') openModal({ title: 'How to play', body: HOW_TO_PLAY });
    else if (act === 'quit') {
      if (confirm('Leave this game? Nobody wins this round.')) { ended = true; cleanup(); onQuit(); }
    }
  }

  el.addEventListener('click', onClick);
  beginPhase(true);
}
