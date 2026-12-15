// Online screens: join form, waiting room, the online table and the online result.
// Every player, the host included, plays through startOnlineTable(); the host's browser
// additionally runs a RoomHost (see online/host.js) that referees the game.

import { cardHTML } from '../cards/render.js';
import { canBoost, bestSet } from '../engine/game.js';
import { getStore, explain } from '../online/store.js';
import {
  roomPath, handPath, movePath, revealPath, joinRoom, leaveRoom, normalizeCode, isValidCode, joinLink, CODE_LENGTH,
} from '../online/rooms.js';
import { tableHTML, statusText, splashHTML, drawSplashHTML, scoreboardHTML, seatHue } from './table-view.js';
import { getDifficulty } from '../engine/difficulty.js';
import { suggestPass } from '../engine/bots.js';
import { scoreKey } from '../online/host.js';
import { openModal, HOW_TO_PLAY } from './modal.js';
import { load, save } from '../storage.js';
import { esc, initial } from '../util.js';
import { btOnlineResult } from '../baniantree.js';

const STALE_MS = 50000; // no host heartbeat for this long → host is gone

/* ------------------------------------------------------------------ shared bits */

export function roomCodeHTML(code) {
  return `<div class="room-code" aria-label="Room code ${[...code].join(' ')}">
    ${[...code].map((ch) => `<span>${esc(ch)}</span>`).join('')}
  </div>`;
}

export async function shareRoom(code) {
  const url = joinLink(code);
  const text = `Join my BOOST room: ${code}`;
  try {
    if (navigator.share) { await navigator.share({ title: 'BOOST', text, url }); return 'Shared'; }
  } catch (e) { if (e?.name === 'AbortError') return ''; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); return 'Link copied'; } catch { return url; }
}

export function seatListHTML(seats, { meUid, hostUid, removable = false } = {}) {
  return `<ul class="lobby-seats">${seats.map((s, i) => `
    <li class="lobby-seat">
      <span class="avatar" style="--h:${seatHue(i)}">${esc(initial(s.name))}</span>
      <span class="lobby-name">${esc(s.name)}${s.uid && s.uid === meUid ? ' <small>you</small>' : ''}</span>
      <span class="lobby-tag">${s.isBot ? 'Bot' : s.uid === hostUid ? 'Host' : 'Joined'}</span>
      ${removable && i > 0 ? `<button class="icon-btn" data-remove-seat="${i}" aria-label="Remove ${esc(s.name)}">✕</button>` : ''}
    </li>`).join('')}</ul>`;
}

function messageScreen(el, { title, body, action = 'Home', onAction }) {
  el.innerHTML = `<div class="screen"><main class="center-main">
    <h1 class="msg-title">${esc(title)}</h1><p class="lede">${esc(body)}</p>
    <button class="btn btn-primary btn-lg" data-act="ok">${esc(action)}</button></main></div>`;
  el.onclick = (e) => { if (e.target.closest('[data-act="ok"]')) onAction(); };
}

/* ------------------------------------------------------------------ join */

export function joinScreen(el, { code: preset = '', onBack, onJoined }) {
  const saved = load('onlineName', '');
  el.innerHTML = `
  <div class="screen">
    <header class="bar"><button class="icon-btn" data-act="back" aria-label="Back">‹</button><h1>Join a room</h1><span class="bar-spacer"></span></header>
    <main class="scroll">
      <form class="panel" id="join-form" novalidate>
        <label class="field"><span>Room code</span>
          <input class="input code-input" id="code" value="${esc(normalizeCode(preset))}" maxlength="${CODE_LENGTH + 2}"
            autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE" inputmode="text" required></label>
        <label class="field"><span>Your name</span>
          <input class="input" id="name" value="${esc(saved)}" maxlength="16" placeholder="e.g. Kavya" autocomplete="nickname" required></label>
        <p class="error" id="join-err" role="alert" hidden></p>
        <button class="btn btn-primary btn-lg block" type="submit">Join</button>
      </form>
      <p class="hint center">Ask the host for the 5-letter code on their screen.</p>
    </main>
  </div>`;
  const err = el.querySelector('#join-err');
  const codeInput = el.querySelector('#code');
  codeInput.addEventListener('input', () => { codeInput.value = normalizeCode(codeInput.value); });
  (preset ? el.querySelector('#name') : codeInput).focus();
  el.onclick = (e) => { if (e.target.closest('[data-act="back"]')) onBack(); };
  el.querySelector('#join-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = normalizeCode(codeInput.value);
    const name = el.querySelector('#name').value.trim();
    const btn = e.submitter || el.querySelector('[type=submit]');
    const fail = (m) => { err.textContent = m; err.hidden = false; btn.disabled = false; btn.textContent = 'Join'; };
    if (!isValidCode(code)) return fail(`Room codes are ${CODE_LENGTH} letters and numbers.`);
    if (!name) return fail('Add your name so others know who you are.');
    save('onlineName', name);
    btn.disabled = true; btn.textContent = 'Joining…';
    try {
      const store = await getStore();
      await joinRoom(store, code, name);
      onJoined({ store, code });
    } catch (ex) {
      fail(ex.code && !String(ex.code).includes('/') && !String(ex.code).includes('permission') ? ex.message : explain(ex));
    }
  });
}

/* ------------------------------------------------------------------ waiting room */

export function waitingRoom(el, { store, code, onExit }) {
  let room = null;
  let lastBeat = performance.now();
  let beatValue = null;
  let done = false;
  const unsub = store.watchDoc(roomPath(code), (r) => {
    if (done) return;
    room = r;
    if (!r || r.status === 'closed') return finish(() => messageScreen(el, { title: 'Room closed', body: 'The host closed this room.', onAction: onExit }));
    if (r.heartbeat !== beatValue) { beatValue = r.heartbeat; lastBeat = performance.now(); }
    const seated = r.seats.some((s) => s.uid === store.uid);
    if (r.status === 'playing' && seated) {
      return finish(() => startOnlineTable(el, { store, code, onExit }));
    }
    render();
  }, (e) => finish(() => messageScreen(el, { title: "Can't reach the room", body: explain(e), onAction: onExit })));
  const tick = setInterval(render, 5000);

  function finish(next) { done = true; unsub(); clearInterval(tick); next(); }

  function render() {
    if (!room || done) return;
    const seated = room.seats.some((s) => s.uid === store.uid);
    const host = room.seats[0]?.name || 'the host';
    const stale = performance.now() - lastBeat > STALE_MS;
    el.innerHTML = `
    <div class="screen">
      <header class="bar"><button class="icon-btn" data-act="leave" aria-label="Leave room">‹</button><h1>Room</h1><span class="bar-spacer"></span></header>
      <main class="scroll">
        <section class="panel center">
          ${roomCodeHTML(code)}
          <p class="status">${stale ? `${esc(host)} seems to be offline…`
            : !seated ? (room.seats.length >= 8 ? 'This room is full. Waiting for a free seat…' : 'Joining…')
            : room.status === 'playing' ? 'A game is in progress. You will join the next one.'
            : `Waiting for ${esc(host)} to start`}</p>
          <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>
        </section>
        <section class="panel">
          <h2>Players <span class="count">${room.seats.length}</span></h2>
          ${seatListHTML(room.seats, { meUid: store.uid, hostUid: room.hostUid })}
        </section>
      </main>
      <footer class="bar-bottom one"><button class="btn block" data-act="leave">Leave room</button></footer>
    </div>`;
  }

  el.onclick = async (e) => {
    if (!e.target.closest('[data-act="leave"]')) return;
    await leaveRoom(store, code);
    finish(onExit);
  };
}

/* ------------------------------------------------------------------ online table */

/**
 * host (optional): the RoomHost when this browser is the host. makeDeck (host only) builds a
 * fresh deck for "Play again". onLobby (host only) returns the host to the lobby screen.
 */
export function startOnlineTable(el, { store, code, host = null, makeDeck = null, onLobby = null, onExit }) {
  const me = store.uid;
  let room = null;
  let hand = null;
  let selected = null;
  let pending = null;      // { round, cardId } sent but not yet confirmed by the host
  let boostSent = null;    // round in which we called BOOST
  let lastRound = 0;
  let animateIn = false;
  let beatValue = null;
  let lastBeat = performance.now();
  let view = 'table';      // table | splash | result
  let shownGame = 0;
  let reveal = [];
  let closed = false;
  let splashTimer = null;
  let turnStart = performance.now(); // when this round's hand reached us (Hard mode's clock)
  const hinter = { hand: [], hintTarget: null };
  const pointsOf = (seat) => (seat ? room.scores?.[scoreKey(seat)] || 0 : 0);

  const unsubs = [
    store.watchDoc(roomPath(code), onRoom, onError),
    store.watchDoc(handPath(code, me), (h) => { onHand(h); }, onError),
    store.watchCol(`${roomPath(code)}/reveal`, (rows) => { reveal = rows.map((r) => r.data); if (view === 'result') render(); }, onError),
  ];
  const tick = setInterval(() => render(), 5000);
  let clock = null; // re-render when the turn clock runs out

  function exit(next) {
    if (closed) return;
    closed = true;
    unsubs.forEach((u) => u());
    clearInterval(tick);
    clearTimeout(splashTimer);
    clearTimeout(clock);
    el.removeEventListener('click', onClick);
    next?.();
  }

  function onError(e) {
    exit(() => messageScreen(el, { title: "Lost the room", body: explain(e), onAction: () => { host?.stop(); onExit(); } }));
  }

  function onRoom(r) {
    if (closed) return;
    if (!r || r.status === 'closed') {
      return exit(() => (host ? onExit() : messageScreen(el, { title: 'Room closed', body: 'The host closed this room.', onAction: onExit })));
    }
    if (r.heartbeat !== beatValue) { beatValue = r.heartbeat; lastBeat = performance.now(); }
    const newGame = r.gameId !== room?.gameId;
    room = r;
    if (r.status === 'lobby') return exit(host ? onLobby : () => waitingRoom(el, { store, code, onExit }));
    if (!r.seats.some((s) => s.uid === me)) {
      return exit(() => messageScreen(el, { title: 'Not in this game', body: 'You were removed from the room.', onAction: onExit }));
    }
    if (r.status === 'playing' && (newGame || view !== 'table')) {
      view = 'table'; selected = null; pending = null; boostSent = null; lastRound = 0; shownGame = r.gameId;
    }
    if (r.status === 'over' && view === 'table') {
      view = 'splash';
      splashTimer = setTimeout(() => { view = 'result'; render(); }, 1800);
    }
    render();
  }

  function onHand(h) {
    if (closed) return;
    hand = h;
    if (h && h.round !== lastRound) {
      animateIn = lastRound > 0 && h.round > lastRound;
      lastRound = h.round;
      selected = null;
      pending = null;
      turnStart = performance.now();
      clearTimeout(clock);
      const ms = getDifficulty(room?.difficulty).turnMs ? getDifficulty(room?.difficulty).onlineTurnMs : 0;
      if (ms) clock = setTimeout(render, ms + 50);
    }
    render();
  }

  const mySeat = () => room.seats.findIndex((s) => s.uid === me);
  const cardsNow = () => (hand && room && hand.gameId === room.gameId ? hand.cards : []);

  function render() {
    if (closed || !room) return;
    if (view === 'result') return renderResult();
    const seats = room.seats;
    const n = seats.length;
    const my = mySeat();
    const to = seats[(my + 1) % n];
    const from = seats[(my - 1 + n) % n];
    const cards = cardsNow();
    const dealt = cards.length === 4 && hand.round === room.round;
    const ended = room.status !== 'playing';
    const passing = !!room.passing;
    const picked = !!room.ready?.[my] || (pending && pending.round === room.round);
    const pickedId = pending && pending.round === room.round ? pending.cardId : null;
    const eligible = dealt && canBoost(cards) && !ended && boostSent !== room.round;
    const stale = performance.now() - lastBeat > STALE_MS;
    const level = getDifficulty(room.difficulty);
    const isLast = !!room.maxRounds && room.round >= room.maxRounds;
    hinter.hand = cards;
    const hintId = level.hint && dealt && !picked && !eligible && !ended && !passing ? suggestPass(hinter) : null;
    const turnMs = level.turnMs ? level.onlineTurnMs : 0;
    const elapsed = performance.now() - turnStart;
    const timer = turnMs && dealt && !picked && !ended && !passing && !canBoost(cards) && elapsed < turnMs
      ? { ms: turnMs, elapsed } : null;
    const others = Array.from({ length: n - 1 }, (_, k) => (my + k + 1) % n).map((i) => ({
      name: seats[i].name, seat: i, ready: !!room.ready?.[i], points: pointsOf(seats[i]),
      tag: seats[i].isBot ? '' : seats[i].uid === room.hostUid ? 'host' : '',
      isTo: i === (my + 1) % n, isFrom: i === (my - 1 + n) % n && n > 2,
    }));
    const winner = room.winner;
    el.innerHTML = tableHTML({
      round: room.round,
      maxRounds: room.maxRounds || 0,
      lastRound: isLast,
      next: { name: to.name, seat: (my + 1) % n, tag: to.isBot ? 'bot' : to.uid === room.hostUid ? 'host' : '', points: pointsOf(to) },
      myPoints: pointsOf(seats[my]),
      meter: level.meter,
      cue: level.cue,
      timer,
      subtitle: `Room ${code} · ${level.label} · ${room.deckLabel || 'BOOST'}`,
      others,
      hand: cards,
      classFor: (c) => {
        const cls = [];
        if (pickedId === c.id) cls.push('is-picked', 'is-locked', passing ? 'is-leaving' : '');
        else if (selected === c.id) cls.push('is-picked');
        if (hand?.received === c.id) cls.push('is-new', animateIn ? 'anim-in' : '');
        if (hintId === c.id && selected !== c.id) cls.push('is-hint');
        return cls.join(' ');
      },
      selected,
      pickedId,
      eligible,
      locked: picked || passing || ended || !dealt,
      best: bestSet(cards),
      status: !dealt && !ended ? 'Dealing…'
        : boostSent === room.round && !ended ? 'BOOST called…'
        : hintId && !selected ? `Tip: pass the glowing card to ${to.name}`
        : statusText({ ended, passing, eligible, picked, selected, toName: to.name, cue: level.cue, lastRound: isLast }),
      toName: to.name,
      handLabel: '',
      overlay: (view === 'splash' && room.draw ? drawSplashHTML()
        : view === 'splash' && winner ? splashHTML(winner.name, winner.title, winner.uid === me) : '') +
        (stale && !host ? `<div class="overlay handoff"><div class="handoff-card"><h2>Host offline</h2>
          <p>${esc(seats[0].name)} hasn't been seen for a while. The game continues if they come back.</p>
          <button class="btn" data-act="quit">Leave room</button></div></div>` : ''),
    });
    animateIn = false;
  }

  function renderResult() {
    const w = room.winner;
    const mine = reveal.filter((r) => r.gameId === room.gameId).sort((a, b) => a.seat - b.seat);
    const win = mine.find((r) => r.seat === w?.seat);
    const iWon = w?.uid === me;
    const level = getDifficulty(room.difficulty);
    if (room.draw || w) btOnlineResult({ key: `${code}:${room.gameId}`, iWon, isHost: !!host, level: level.id, players: room.seats.length, round: room.round, points: w?.points || 0 });
    const board = scoreboardHTML(room.seats
      .map((s, i) => ({ name: s.name, me: s.uid === me, points: pointsOf(s), gained: w && i === w.seat ? w.points || 0 : 0 }))
      .sort((a, b) => b.points - a.points), { title: 'Room points' });
    el.innerHTML = `
    <div class="screen result">
      ${iWon ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 36 }, (_, i) =>
        `<i style="--x:${(i * 37) % 100};--d:${(i % 7) * 0.12}s;--h:${(i * 47) % 360}"></i>`).join('')}</div>` : ''}
      <main class="result-main">
        <p class="eyebrow">Room ${esc(code)} · ${level.label} · ${room.round - 1} pass${room.round === 2 ? '' : 'es'}</p>
        <h1 class="result-title">${room.draw ? 'Out of rounds' : iWon ? 'You win!' : `${esc(w?.name || 'Someone')} got there first`}</h1>
        ${room.draw
          ? `<p class="lede">Nobody collected four of a kind in ${room.maxRounds} rounds. It's a draw, so nobody scores.</p>`
          : `<p class="lede">All four cards from the <b>${esc(w?.title || '')}</b> group${w?.categoryLabel ? ` · ${esc(w.categoryLabel)}` : ''}${w?.points ? ` · <b class="gain">+${w.points} points</b>` : ''}</p>
        <div class="result-hand">${(win?.cards || []).map((c, i) => cardHTML(c, { className: 'flip-in', style: `--i:${i}` })).join('')}</div>`}
        ${board}
        <section class="others"><h2>${room.draw ? 'Final hands' : 'Everyone else'}</h2>
          ${mine.filter((r) => r.seat !== w?.seat).map((r) => `
            <div class="other-row"><span class="other-name">${esc(r.name)}${r.uid === me ? ' (you)' : ''}</span>
              <div class="other-cards">${r.cards.map((c) => cardHTML(c, { className: 'thumb' })).join('')}</div></div>`).join('')}
        </section>
        <div class="result-actions">
          ${host
            ? `<button class="btn btn-primary btn-lg block" data-act="again">Play again</button>
               <button class="btn block" data-act="lobby">Back to lobby</button>
               <button class="btn btn-ghost block" data-act="close">Close room</button>`
            : `<p class="hint center">Waiting for ${esc(room.seats[0]?.name || 'the host')} to start the next game…</p>
               <button class="btn block" data-act="quit">Leave room</button>`}
        </div>
      </main>
    </div>`;
  }

  async function sendMove(data) {
    try {
      await store.set(movePath(code, me), { gameId: room.gameId, round: room.round, pick: null, boost: false, at: Date.now(), ...data });
    } catch (e) {
      pending = null; boostSent = null; render();
      openModal({ title: "That didn't go through", body: `<p>${esc(explain(e))}</p>` });
    }
  }

  async function onClick(e) {
    const card = e.target.closest('.hand [data-card-id]');
    if (card) {
      const my = mySeat();
      if (room.status !== 'playing' || room.passing || room.ready?.[my] || pending) return;
      const id = card.dataset.cardId;
      selected = selected === id ? null : id;
      render();
      el.querySelector(`[data-card-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'pass' && selected) {
      pending = { round: room.round, cardId: selected };
      selected = null;
      render();
      sendMove({ pick: pending.cardId });
    } else if (act === 'boost' && canBoost(cardsNow())) {
      boostSent = room.round;
      render();
      sendMove({ boost: true, pick: pending?.cardId || null });
    } else if (act === 'help') {
      openModal({ title: 'How to play', body: HOW_TO_PLAY });
    } else if (act === 'again' && host) {
      e.target.disabled = true;
      try { await host.startGame(makeDeck); } catch (ex) { e.target.disabled = false; openModal({ title: "Couldn't start", body: `<p>${esc(ex.message)}</p>` }); }
    } else if (act === 'lobby' && host) {
      await host.store.set(roomPath(code), { status: 'lobby', winner: null }, true);
    } else if (act === 'close' && host) {
      if (confirm('Close this room for everyone?')) { await host.close(); exit(onExit); }
    } else if (act === 'quit') {
      if (host) {
        if (confirm('Leave and close this room for everyone?')) { await host.close(); exit(onExit); }
      } else if (room.status !== 'playing' || confirm('Leave this game? The others keep playing, and your seat passes automatically.')) {
        await leaveRoom(store, code);
        exit(onExit);
      }
    }
  }

  el.addEventListener('click', onClick);
}
