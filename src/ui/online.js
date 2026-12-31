// Online screens: join form, waiting room, the online table and the online result.
// Every player, the host included, plays through startOnlineTable(); the host's browser
// additionally runs a RoomHost (see online/host.js) that referees the game.

import { cardHTML } from '../cards/render.js';
import { canBoost, bestSet } from '../engine/game.js';
import { getStore, explain } from '../online/store.js';
import { recordFriends } from '../social.js';
import {
  roomPath, handPath, movePath, joinRoom, leaveRoom, normalizeCode, isValidCode, joinLink, CODE_LENGTH,
} from '../online/rooms.js';
import { tableHTML, statusText, splashHTML, drawSplashHTML, scoreboardHTML, seatHue, seatHTML } from './table-view.js';
import { getDifficulty } from '../engine/difficulty.js';
import { suggestPass } from '../engine/bots.js';
import { normalizeRules, rulesSummary, visibleClockMs, teamOf, partnerSeat, TEAM_NAMES, TEAM_ICONS } from '../engine/rules.js';
import { encodePick, eventText } from '../engine/specials.js';
import { nextMatch } from '../engine/tournament.js';
import { seatScoreKey } from '../online/host.js';
import { openModal, HOW_TO_PLAY } from './modal.js';
import { confettiHTML, xpHTML, tourneyHTML, toast } from './extras.js';
import { recordGame } from '../progress.js';
import { load, save } from '../storage.js';
import { esc, initial } from '../util.js';
import { btOnlineResult, btTrophy } from '../baniantree.js';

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
      <span class="avatar ${s.uid && s.uid === meUid ? 'my-frame' : ''}" style="--h:${seatHue(i)}">${esc(initial(s.name))}</span>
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
    const member = (r.members || r.seats).some((s) => s.uid === store.uid);
    if ((r.status === 'playing' && seated) || (r.tournament && member && r.status !== 'lobby' && r.gameId)) {
      return finish(() => startOnlineTable(el, { store, code, onExit }));
    }
    render();
  }, (e) => finish(() => messageScreen(el, { title: "Can't reach the room", body: explain(e), onAction: onExit })));
  const tick = setInterval(render, 5000);

  function finish(next) { done = true; unsub(); clearInterval(tick); next(); }

  function render() {
    if (!room || done) return;
    const list = room.members || room.seats;
    const seated = list.some((s) => s.uid === store.uid);
    const host = list[0]?.name || 'the host';
    const stale = performance.now() - lastBeat > STALE_MS;
    el.innerHTML = `
    <div class="screen">
      <header class="bar"><button class="icon-btn" data-act="leave" aria-label="Leave room">‹</button><h1>Room</h1><span class="bar-spacer"></span></header>
      <main class="scroll">
        <section class="panel center">
          ${roomCodeHTML(code)}
          <p class="status">${stale ? `${esc(host)} seems to be offline…`
            : !seated ? (list.length >= 8 ? 'This room is full. Waiting for a free seat…' : 'Joining…')
            : room.status === 'playing' ? 'A game is in progress. You will join the next one.'
            : `Waiting for ${esc(host)} to start`}</p>
          <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>
        </section>
        <section class="panel">
          <h2>Players <span class="count">${list.length}</span></h2>
          ${seatListHTML(list, { meUid: store.uid, hostUid: room.hostUid })}
          ${room.rules ? `<p class="hint">${esc(rulesSummary(normalizeRules(room.rules)))}</p>` : ''}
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
 * In a knockout, room members who aren't in the current match watch it here.
 */
export function startOnlineTable(el, { store, code, host = null, makeDeck = null, onLobby = null, onExit }) {
  const me = store.uid;
  let room = null;
  let hand = null;
  let selected = null;
  let armed = false;
  let pending = null;      // { round, cardId } sent but not yet confirmed by the host
  let boostSent = null;    // round in which we called BOOST
  let lastRound = 0;
  let animateIn = false;
  let beatValue = null;
  let lastBeat = performance.now();
  let view = 'table';      // table | splash | result
  let reveal = [];
  let closed = false;
  let splashTimer = null;
  let turnStart = performance.now(); // when this round's hand reached us (the turn clock)
  const hinter = { hand: [], hintTarget: null };
  const xpSeen = new Map(); // gameId → XP result, so it's counted once
  const rulesOf = () => normalizeRules(room?.rules);
  const pointsOf = (i) => (i >= 0 && room.seats[i] ? room.scores?.[seatScoreKey(room.seats, i, room.teams)] || 0 : 0);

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
    const member = (r.members || r.seats).some((s) => s.uid === me);
    if (!member) {
      return exit(() => messageScreen(el, { title: 'Not in this game', body: 'You were removed from the room.', onAction: onExit }));
    }
    if (mySeat() < 0 && !r.tournament && !host) return exit(() => waitingRoom(el, { store, code, onExit }));
    if (r.status === 'playing' && (newGame || view !== 'table')) {
      view = 'table'; selected = null; armed = false; pending = null; boostSent = null; lastRound = 0;
    }
    if (r.status === 'over' && view === 'table') {
      view = 'splash';
      splashTimer = setTimeout(() => { view = 'result'; render(); }, mySeat() < 0 || (!r.winner && !r.draw) ? 0 : 1800);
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
      armed = false;
      pending = null;
      turnStart = performance.now();
      clearTimeout(clock);
      const ms = room ? visibleClockMs(getDifficulty(room.difficulty), rulesOf(), true) : 0;
      if (ms) clock = setTimeout(render, ms + 50);
    }
    render();
  }

  const mySeat = () => room.seats.findIndex((s) => s.uid === me);
  const cardsNow = () => (hand && room && hand.gameId === room.gameId ? hand.cards : []);

  function render() {
    if (closed || !room) return;
    if (view === 'result') return renderResult();
    const my = mySeat();
    if (my < 0) return renderWatch();
    const rules = rulesOf();
    const size = rules.handSize;
    const seats = room.seats;
    const n = seats.length;
    const to = seats[(my + 1) % n];
    const cards = cardsNow();
    const dealt = cards.length === size && hand.round === room.round;
    const ended = room.status !== 'playing';
    const passing = !!room.passing;
    const picked = !!room.ready?.[my] || (pending && pending.round === room.round);
    const pickedId = pending && pending.round === room.round ? pending.cardId : null;
    const frozen = dealt && !!hand.frozen && !ended;
    const eligible = dealt && canBoost(cards, size) && !frozen && !ended && boostSent !== room.round;
    const stale = performance.now() - lastBeat > STALE_MS;
    const level = getDifficulty(room.difficulty);
    const isLast = !!room.maxRounds && room.round >= room.maxRounds;
    const teams = !!room.teams && n === 4;
    hinter.hand = cards;
    const hintId = level.hint && dealt && !picked && !eligible && !ended && !passing ? suggestPass(hinter) : null;
    const turnMs = visibleClockMs(level, rules, true);
    const elapsed = performance.now() - turnStart;
    const timer = turnMs && dealt && !picked && !ended && !passing && !eligible && elapsed < turnMs
      ? { ms: turnMs, elapsed } : null;
    const others = Array.from({ length: n - 1 }, (_, k) => (my + k + 1) % n).map((i) => ({
      name: seats[i].name, seat: i, ready: !!room.ready?.[i], points: pointsOf(i),
      tag: seats[i].isBot ? '' : seats[i].uid === room.hostUid ? 'host' : '',
      isTo: i === (my + 1) % n, isFrom: i === (my - 1 + n) % n && n > 2,
      size, team: teams ? teamOf(i) : null, partner: teams && i === partnerSeat(my),
      action: room.actions?.[i] || null, frozen: !!room.frozen?.[i],
    }));
    const winner = room.winner;
    const action = dealt && !picked && hand.action ? hand.action : null;
    const nameOf = (seat) => seats[seat]?.name || '';
    const events = (room.events || []).map((ev) => eventText(ev, my, nameOf));
    el.innerHTML = tableHTML({
      round: room.round,
      maxRounds: room.maxRounds || 0,
      lastRound: isLast,
      next: { name: to.name, seat: (my + 1) % n, tag: to.isBot ? 'bot' : to.uid === room.hostUid ? 'host' : '', points: pointsOf((my + 1) % n) },
      myPoints: pointsOf(my),
      meter: level.meter,
      cue: level.cue,
      timer,
      subtitle: `Room ${code} · ${level.label} · ${room.deckLabel || 'BOOST'}`,
      others,
      hand: cards,
      size,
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
      frozen,
      special: action,
      armed: armed && !!action,
      events,
      teamLine: teams ? `${TEAM_ICONS[teamOf(my)]} Team ${TEAM_NAMES[teamOf(my)]} with ${esc(seats[partnerSeat(my)].name)}` : '',
      locked: picked || passing || ended || !dealt,
      best: bestSet(cards),
      status: !dealt && !ended ? 'Dealing…'
        : boostSent === room.round && !ended ? 'BOOST called…'
        : hintId && !selected && !frozen ? `Tip: pass the glowing card to ${to.name}`
        : statusText({ ended, passing, eligible, picked, selected, toName: to.name, cue: level.cue, lastRound: isLast, frozen }),
      toName: to.name,
      handLabel: room.current ? 'Knockout match' : '',
      overlay: (view === 'splash' && room.draw ? drawSplashHTML()
        : view === 'splash' && winner ? splashHTML(winner.name, winner.title, winner.uid === me || (teams && teamOf(winner.seat) === teamOf(my))) : '') +
        (stale && !host ? `<div class="overlay handoff"><div class="handoff-card"><h2>Host offline</h2>
          <p>${esc((room.members || seats)[0].name)} hasn't been seen for a while. The game continues if they come back.</p>
          <button class="btn" data-act="quit">Leave room</button></div></div>` : ''),
    });
    animateIn = false;
  }

  /** Members who sit out a knockout match see the bracket and the live table. */
  function renderWatch() {
    const t = room.tournament;
    const seats = room.seats;
    const ended = room.status !== 'playing';
    el.innerHTML = `
    <div class="screen">
      <header class="bar"><button class="icon-btn" data-act="quit" aria-label="Leave room">‹</button><h1>Room ${esc(code)}</h1><span class="bar-spacer"></span></header>
      <main class="scroll">
        <section class="panel center">
          <p class="eyebrow">${ended ? 'Match over' : `Watching · round ${room.round}${room.maxRounds ? ` of ${room.maxRounds}` : ''}`}</p>
          <h2>${seats.map((s) => esc(s.name)).join(' vs ')}</h2>
          <div class="seats watch">${seats.map((s, i) => seatHTML({ name: s.name, seat: i, ready: !!room.ready?.[i], size: rulesOf().handSize, action: room.actions?.[i], frozen: !!room.frozen?.[i] })).join('')}</div>
        </section>
        ${t ? tourneyHTML(t, { meKeys: [me], current: room.current }) : ''}
        ${host ? '' : `<p class="hint center">You play when your match comes up.</p>`}
      </main>
    </div>`;
  }

  function renderResult() {
    const w = room.winner;
    const t = room.tournament;
    const mine = reveal.filter((r) => r.gameId === room.gameId).sort((a, b) => a.seat - b.seat);
    const win = mine.find((r) => r.seat === w?.seat);
    const my = mySeat();
    const played = my >= 0;
    const teams = !!room.teams && room.seats.length === 4;
    const iWon = played && !!w && (w.uid === me || (teams && teamOf(w.seat) === teamOf(my)));
    const level = getDifficulty(room.difficulty);
    const rules = rulesOf();
    const champKey = t?.champion || null;
    const iChamp = champKey === me;
    const mw = room.matchWinner;
    const iWonMatch = !!mw && played && (teams ? mw.team === teamOf(my) : mw.seat === my);
    let xp = null;
    if (played && (room.draw || w)) {
      btOnlineResult({ key: `${code}:${room.gameId}`, iWon, isHost: !!host, level: level.id, players: room.seats.length, round: room.round, points: w?.points || 0 });
      if (!xpSeen.has(room.gameId)) {
        // The other humans at this table become friends you can send a daily gift to.
        if (store.kind === 'firebase') recordFriends(code, room.seats).catch(() => {});
        xpSeen.set(room.gameId, recordGame({ won: iWon, draw: !!room.draw, points: iWon ? w.points || 0 : 0, matchWon: iWonMatch, champion: iChamp }));
        if (iWon && teams) btTrophy('team-win', '2v2 team win', '🤝');
        if (iWonMatch) btTrophy('match-win', `Match to ${mw.target}`, '🎯');
        if (iChamp) btTrophy('champion', 'Tournament champion', '🏆');
        if (xpSeen.get(room.gameId).leveledUp) toast(`<b>Level ${xpSeen.get(room.gameId).level}!</b>`);
      }
      xp = xpSeen.get(room.gameId);
    }
    const rows = teams
      ? [0, 1].map((tm) => ({ name: `${TEAM_ICONS[tm]} ${room.seats[tm].name} + ${room.seats[tm + 2].name}`, me: teamOf(my) === tm, points: pointsOf(tm), gained: w && teamOf(w.seat) === tm ? w.points || 0 : 0 }))
      : room.seats.map((s, i) => ({ name: s.name, me: s.uid === me, points: pointsOf(i), gained: w && i === w.seat ? w.points || 0 : 0 }));
    const board = scoreboardHTML(rows.sort((a, b) => b.points - a.points), {
      title: rules.target ? `Match to ${rules.target}` : teams ? 'Team points' : 'Room points',
      note: mw ? `<b>${esc(teams ? `Team ${TEAM_NAMES[mw.team]}` : mw.name)}</b> reached ${mw.target} and wins the match.` : '',
    });
    const champName = champKey ? t.entrants[champKey]?.name : '';
    const nextUp = t?.kind === 'knockout' ? nextMatch(t) : null;
    const again = t && !t.champion ? (t.kind === 'knockout'
      ? (nextUp ? `Next match: ${esc(t.entrants[nextUp.a]?.name)} vs ${esc(t.entrants[nextUp.b]?.name)}` : 'Next match')
      : 'Next game')
      : t ? (t.kind === 'knockout' ? 'New knockout' : 'New series')
      : mw ? 'New match' : 'Play again';
    const title = champKey ? (iChamp ? 'You take the tournament!' : `🏆 ${esc(champName)} takes it`)
      : !w && !room.draw ? 'Bracket updated'
      : room.draw ? 'Out of rounds'
      : mw ? (iWonMatch ? 'You win the match!' : `${esc(teams ? `Team ${TEAM_NAMES[mw.team]}` : mw.name)} wins the match`)
      : iWon ? (teams ? `${TEAM_ICONS[teamOf(my)]} Your team wins!` : 'You win!')
      : `${esc(w?.name || 'Someone')} got there first`;
    el.innerHTML = `
    <div class="screen result">
      ${iWon || iChamp ? confettiHTML() : ''}
      <main class="result-main">
        <p class="eyebrow">Room ${esc(code)} · ${level.label}${w || room.draw ? ` · ${room.round - 1} pass${room.round === 2 ? '' : 'es'}` : ''}</p>
        <h1 class="result-title">${title}</h1>
        ${room.draw
          ? `<p class="lede">Nobody collected ${rules.handSize} of a kind in ${room.maxRounds} rounds. It's a draw, so nobody scores.${t?.kind === 'knockout' ? ' The match will be replayed.' : ''}</p>`
          : w ? `<p class="lede">${teams ? `${esc(w.name)} collected all` : 'All'} ${rules.handSize} cards from the <b>${esc(w?.title || '')}</b> group${w?.categoryLabel ? ` · ${esc(w.categoryLabel)}` : ''}${w?.points ? ` · <b class="gain">+${w.points} points</b>` : ''}</p>
        <div class="result-hand" style="--n:${rules.handSize}">${(win?.cards || []).map((c, i) => cardHTML(c, { className: 'flip-in', style: `--i:${i}` })).join('')}</div>` : ''}
        ${t ? tourneyHTML(t, { meKeys: [me] }) : ''}
        ${t?.autoLines?.length ? `<p class="hint">${t.autoLines.map(esc).join('<br>')}</p>` : ''}
        ${xpHTML(xp, { shop: false })}
        ${w || room.draw ? board : ''}
        ${mine.length ? `<section class="others"><h2>${room.draw ? 'Final hands' : 'Everyone else'}</h2>
          ${mine.filter((r) => r.seat !== w?.seat).map((r) => `
            <div class="other-row"><span class="other-name">${esc(r.name)}${r.uid === me ? ' (you)' : ''}</span>
              <div class="other-cards">${r.cards.map((c) => cardHTML(c, { className: 'thumb' })).join('')}</div></div>`).join('')}
        </section>` : ''}
        <div class="result-actions">
          ${host
            ? `<button class="btn btn-primary btn-lg block" data-act="again">${again}</button>
               <button class="btn block" data-act="lobby">Back to lobby</button>
               <button class="btn btn-ghost block" data-act="close">Close room</button>`
            : `<p class="hint center">Waiting for ${esc((room.members || room.seats)[0]?.name || 'the host')} to start the next game…</p>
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
      if (my < 0 || room.status !== 'playing' || room.passing || room.ready?.[my] || pending) return;
      const id = card.dataset.cardId;
      selected = selected === id ? null : id;
      render();
      el.querySelector(`[data-card-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const action = hand?.gameId === room?.gameId ? hand?.action : null;
    if (act === 'special' && action && !pending) {
      armed = !armed;
      render();
    } else if (act === 'pass' && (selected || (armed && action === 'skip'))) {
      const use = armed && action;
      pending = { round: room.round, cardId: selected };
      selected = null;
      armed = false;
      render();
      sendMove({ pick: encodePick(pending.cardId, use || null) });
    } else if (act === 'boost' && canBoost(cardsNow(), rulesOf().handSize) && !hand?.frozen) {
      boostSent = room.round;
      render();
      sendMove({ boost: true, pick: pending?.cardId || null });
    } else if (act === 'help') {
      openModal({ title: 'How to play', body: HOW_TO_PLAY });
    } else if (act === 'again' && host) {
      e.target.disabled = true;
      try { await host.startGame(makeDeck); } catch (ex) { e.target.disabled = false; openModal({ title: "Couldn't start", body: `<p>${esc(ex.message)}</p>` }); }
    } else if (act === 'lobby' && host) {
      await host.toLobby();
    } else if (act === 'close' && host) {
      if (confirm('Close this room for everyone?')) { await host.close(); exit(onExit); }
    } else if (act === 'quit') {
      if (host) {
        if (confirm('Leave and close this room for everyone?')) { await host.close(); exit(onExit); }
      } else if (room.status !== 'playing' || mySeat() < 0 || confirm('Leave this game? The others keep playing, and your seat passes automatically.')) {
        await leaveRoom(store, code);
        exit(onExit);
      }
    }
  }

  el.addEventListener('click', onClick);
}
