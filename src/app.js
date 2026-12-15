// Screens: home → room setup → table → result. Deck builder hangs off home and setup.
// Online: home → host lobby (setup in online mode) → online table, or home → join → waiting room.

import { listCategories, resolveGroups } from './cards/registry.js';
import { cardHTML } from './cards/render.js';
import { buildPool, availableGroups, generateDeck, cardsForGroup } from './engine/deck.js';
import { startTable } from './ui/table.js';
import { openBuilder, loadDecks } from './ui/builder.js';
import { openModal, HOW_TO_PLAY } from './ui/modal.js';
import {
  joinScreen, waitingRoom, startOnlineTable, roomCodeHTML, seatListHTML, shareRoom,
} from './ui/online.js';
import { getStore, explain } from './online/store.js';
import { createRoom, normalizeCode, MAX_SEATS } from './online/rooms.js';
import { RoomHost } from './online/host.js';
import { load, save } from './storage.js';
import { DIFFICULTY, DIFFICULTY_IDS, getDifficulty, boostPoints } from './engine/difficulty.js';
import { scoreboardHTML } from './ui/table-view.js';
import { esc, initial, shuffle } from './util.js';
import { btLocalResult } from './baniantree.js';

const MAX_PLAYERS = 8;
const MIN_PLAYERS = 2;
const BOT_NAMES = ['Rex', 'Mia', 'Juno', 'Ollie', 'Zara', 'Kiko', 'Bea', 'Taj', 'Nova', 'Pip'];
const DEFAULT_SETUP = {
  players: [
    { name: 'You', isBot: false }, { name: 'Rex', isBot: true },
    { name: 'Mia', isBot: true }, { name: 'Juno', isBot: true },
  ],
  sources: ['animals'],
  customNames: '',
  difficulty: 'medium',
};

let root;
let setup;
/** Set while this browser hosts an online room: { store, code, host: RoomHost } */
let online = null;

export function boot(el) {
  root = el;
  setup = { ...structuredClone(DEFAULT_SETUP), ...load('setup', {}) };
  if (!Array.isArray(setup.players) || setup.players.length < MIN_PLAYERS) setup.players = structuredClone(DEFAULT_SETUP.players);
  if (!Array.isArray(setup.sources)) setup.sources = ['animals'];
  setup.difficulty = getDifficulty(setup.difficulty || setup.speed).id; // older saves had "speed"
  delete setup.speed;

  // Join links look like ?room=ABCDE
  const params = new URLSearchParams(location.search);
  const code = normalizeCode(params.get('room'));
  if (code) {
    params.delete('room');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
    return joinFlow(code);
  }
  home();
}

/** Each screen gets a fresh element so listeners never pile up. */
function screen() {
  const el = document.createElement('div');
  el.className = 'view';
  root.replaceChildren(el);
  window.scrollTo(0, 0);
  return el;
}

const persist = () => save('setup', setup);

/* Points on this device, kept across games, by player name. */
const scoreKey = (name) => String(name).trim().toLowerCase();
const loadScores = () => { const s = load('scores', {}); return s && typeof s === 'object' ? s : {}; };
const players = () => (online ? online.host.seats : setup.players);
const ctx = (list = players()) => ({ playerNames: list.map((p) => p.name.trim()).filter(Boolean), customNames: setup.customNames });

function sourceLabel(sid) {
  if (sid.startsWith('deck:')) return loadDecks().find((d) => `deck:${d.id}` === sid)?.name || 'Custom deck';
  return listCategories().find((c) => c.id === sid)?.label || sid;
}
const deckLabel = () => (setup.sources.length > 2 ? 'Mixed deck' : setup.sources.map(sourceLabel).join(' + '));

/* ------------------------------------------------------------------ home */

function home() {
  const el = screen();
  const fanCats = shuffle(['animals', 'fruits', 'vehicles', 'characters', 'birds', 'symbols']);
  const sample = resolveGroups(fanCats[0])[0];
  const fan = sample ? cardsForGroup(sample) : [];
  el.innerHTML = `
  <div class="screen home">
    <main class="home-main">
      <div class="fan" aria-hidden="true">${fan.map((c, i) => cardHTML(c, { style: `--i:${i}` })).join('')}</div>
      <h1 class="logo">BOOST</h1>
      <p class="tagline">Collect four of a kind. Shout BOOST first.</p>
      <div class="home-actions">
        <button class="btn btn-primary btn-lg block" data-act="host">Host online room</button>
        <button class="btn block" data-act="join">Join with a code</button>
        <button class="btn block" data-act="play">Play on this device</button>
        <div class="home-row">
          <button class="btn btn-ghost" data-act="decks">Card decks</button>
          <button class="btn btn-ghost" data-act="rules">How to play</button>
        </div>
      </div>
    </main>
  </div>`;
  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'play') setupScreen();
    else if (act === 'host') hostFlow();
    else if (act === 'join') joinFlow('');
    else if (act === 'decks') openBuilder(screen(), { onBack: home });
    else if (act === 'rules') openModal({ title: 'How to play', body: HOW_TO_PLAY });
  };
}

/* ------------------------------------------------------------------ online entry points */

function joinFlow(code) {
  joinScreen(screen(), {
    code,
    onBack: home,
    onJoined: ({ store, code: c }) => waitingRoom(screen(), { store, code: c, onExit: home }),
  });
}

async function hostFlow() {
  const el = screen();
  el.innerHTML = `<div class="screen"><main class="center-main"><p class="status">Opening a room…</p>
    <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div></main></div>`;
  const local = setup.players.find((p) => !p.isBot)?.name?.trim();
  const hostName = load('onlineName', '') || (local && local.toLowerCase() !== 'you' ? local : 'Host');
  try {
    const store = await getStore();
    const code = await createRoom(store, { hostName, difficulty: setup.difficulty });
    const host = new RoomHost(store, code, { hostName, difficulty: setup.difficulty });
    online = { store, code, host };
    host.watchLobby(() => onSeatsChanged());
    setupScreen();
  } catch (e) {
    el.innerHTML = `<div class="screen"><main class="center-main">
      <h1 class="msg-title">Couldn't open a room</h1><p class="lede">${esc(explain(e))}</p>
      <button class="btn btn-primary btn-lg" data-act="back">Back</button></main></div>`;
    el.onclick = (ev) => { if (ev.target.closest('[data-act="back"]')) home(); };
  }
}

let onSeatsChanged = () => {};

async function leaveHosting() {
  const o = online;
  online = null;
  onSeatsChanged = () => {};
  if (o) await o.host.close();
}

/* ------------------------------------------------------------------ setup */

function validate() {
  const list = players();
  const errs = [];
  const n = list.length;
  const names = list.map((p) => p.name.trim());
  if (n < MIN_PLAYERS) errs.push(online ? 'Waiting for at least one more player. Share the code, or add a bot.' : 'You need at least 2 players.');
  if (names.some((x) => !x)) errs.push('Every player needs a name.');
  else if (new Set(names.map((x) => x.toLowerCase())).size !== n) errs.push('Each player needs a different name.');
  if (!list.some((p) => !p.isBot)) errs.push('At least one player has to be human.');
  if (!setup.sources.length) errs.push('Pick at least one kind of card.');
  const pool = buildPool(setup.sources, ctx(list), loadDecks());
  const avail = availableGroups(pool);
  if (setup.sources.length && n >= MIN_PLAYERS && avail < n) {
    errs.push(`This deck has ${avail} matching group${avail === 1 ? '' : 's'}. ${n} players need ${n}. Add more kinds of cards or remove a player.`);
  }
  return { errs, pool, n, avail };
}

function localPlayersHTML() {
  const playerRow = (p, i) => `
    <li class="player-row">
      <span class="avatar" style="--h:${i * 57 + 260}">${esc(initial(p.name))}</span>
      <input class="input" data-name="${i}" value="${esc(p.name)}" maxlength="16" aria-label="Player ${i + 1} name">
      <div class="seg" role="group" aria-label="Player ${i + 1} type">
        <button type="button" data-kind="${i}:human" aria-pressed="${!p.isBot}">Human</button>
        <button type="button" data-kind="${i}:bot" aria-pressed="${p.isBot}">Bot</button>
      </div>
      <button class="icon-btn" data-drop="${i}" aria-label="Remove ${esc(p.name)}" ${setup.players.length <= MIN_PLAYERS ? 'disabled' : ''}>✕</button>
    </li>`;
  return `
    <div class="panel-head"><h2>Players <span class="count">${setup.players.length}</span></h2>
      <button class="btn btn-small" data-act="add" ${setup.players.length >= MAX_PLAYERS ? 'disabled' : ''}>＋ Add</button></div>
    <ul class="players">${setup.players.map(playerRow).join('')}</ul>
    <p class="hint">More than one human? You'll pass the device between turns.</p>`;
}

function lobbySeatsHTML() {
  const { host, store } = online;
  return `
    <div class="panel-head sub"><h3>Players <span class="count">${host.seats.length}/${MAX_SEATS}</span></h3>
      <button class="btn btn-small" data-act="add-bot" ${host.canAddBot() ? '' : 'disabled'}>＋ Bot</button></div>
    ${seatListHTML(host.seats, { meUid: store.uid, hostUid: store.uid, removable: true })}`;
}

function onlinePlayersHTML() {
  const { code, host } = online;
  return `
    <div class="panel-head"><h2>Room code</h2>
      <button class="btn btn-small btn-primary" data-act="share">Invite</button></div>
    ${roomCodeHTML(code)}
    <p class="hint center" id="share-msg">Friends tap <b>Join with a code</b>, or open your invite link.</p>
    <label class="field"><span>Your name</span>
      <input class="input" id="host-name" value="${esc(host.hostName)}" maxlength="16" autocomplete="nickname"></label>
    <div id="lobby-seats">${lobbySeatsHTML()}</div>`;
}

function setupScreen() {
  const el = screen();
  const decks = loadDecks();
  const cats = listCategories();

  const chip = (id, icon, label, hint = '') => `
    <button type="button" class="chip" data-src="${esc(id)}" aria-pressed="${setup.sources.includes(id)}" ${hint ? `title="${esc(hint)}"` : ''}>
      <span class="chip-icon" aria-hidden="true">${esc(icon)}</span><span>${esc(label)}</span>
    </button>`;

  el.innerHTML = `
  <div class="screen">
    <header class="bar">
      <button class="icon-btn" data-act="back" aria-label="Back">‹</button>
      <h1>${online ? 'Online room' : 'New room'}</h1><span class="bar-spacer"></span>
    </header>
    <main class="scroll">
      <section class="panel">${online ? onlinePlayersHTML() : localPlayersHTML()}</section>

      <section class="panel">
        <div class="panel-head"><h2>Cards</h2>
          <button class="btn btn-small btn-ghost" data-act="mix">Mix everything</button></div>
        <p class="hint">Pick one or more. Picking several makes a mixed deck.</p>
        <div class="chips">${cats.map((c) => chip(c.id, c.icon, c.label, c.hint)).join('')}</div>
        ${setup.sources.includes('names') ? `
          <label class="field"><span>Custom names, separated by commas</span>
            <textarea class="input" id="custom-names" rows="2" placeholder="Amma, Appa, Kavya, Arjun">${esc(setup.customNames)}</textarea></label>` : ''}
        <div class="panel-head sub"><h3>Your decks</h3>
          ${online ? '' : '<button class="btn btn-small" data-act="new-deck">＋ Create deck</button>'}</div>
        ${decks.length ? `<div class="chips">${decks.map((d) => chip(`deck:${d.id}`, '⭐', d.name)).join('')}</div>`
          : `<p class="hint">${online ? 'Decks you make under Card decks show up here.' : 'Make a deck from your own words, emojis or pictures.'}</p>`}
      </section>

      <section class="panel">
        <h2>Difficulty</h2>
        <div class="seg wide" role="group" aria-label="Difficulty">
          ${DIFFICULTY_IDS.map((id) => `<button type="button" data-level="${id}" aria-pressed="${setup.difficulty === id}">${DIFFICULTY[id].label}</button>`).join('')}
        </div>
        ${levelInfoHTML()}
      </section>
      <div id="summary"></div>
    </main>
    <footer class="bar-bottom">
      <button class="btn" data-act="preview">Preview</button>
      <button class="btn btn-primary btn-lg" data-act="start">Start game</button>
    </footer>
  </div>`;

  const renderSummary = () => {
    const v = validate();
    el.querySelector('#summary').innerHTML = `
      <div class="summary ${v.errs.length ? 'has-error' : ''}" aria-live="polite">
        <div class="summary-line"><b>${v.n} player${v.n === 1 ? '' : 's'}</b> → <b>${v.n} matching group${v.n === 1 ? '' : 's'}</b> → <b>${v.n * 4} cards</b></div>
        <div class="summary-sub">${esc(deckLabel() || 'No cards picked')} · ${v.avail} group${v.avail === 1 ? '' : 's'} available</div>
        ${v.errs.map((x) => `<p class="error">${esc(x)}</p>`).join('')}
      </div>`;
    el.querySelector('[data-act="start"]').disabled = v.errs.length > 0;
    el.querySelector('[data-act="preview"]').disabled = v.avail === 0;
  };
  renderSummary();

  // Live lobby: redraw only the seat list and summary, so typing isn't interrupted.
  onSeatsChanged = () => {
    const box = el.querySelector('#lobby-seats');
    if (!box || !el.isConnected) return;
    box.innerHTML = lobbySeatsHTML();
    el.querySelector('.level-info')?.replaceWith(htmlNode(levelInfoHTML()));
    renderSummary();
  };

  el.oninput = (e) => {
    const t = e.target;
    if (t.dataset.name !== undefined) {
      setup.players[+t.dataset.name].name = t.value;
      t.parentElement.querySelector('.avatar').textContent = initial(t.value);
    } else if (t.id === 'custom-names') setup.customNames = t.value;
    else if (t.id === 'host-name') {
      save('onlineName', t.value.trim());
      online.host.setHostName(t.value);
    }
    persist();
    renderSummary();
  };

  el.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.kind) {
      const [i, k] = d.kind.split(':');
      setup.players[+i].isBot = k === 'bot';
    } else if (d.drop) {
      setup.players.splice(+d.drop, 1);
    } else if (d.removeSeat) {
      return online.host.removeSeat(+d.removeSeat);
    } else if (d.src) {
      setup.sources = setup.sources.includes(d.src) ? setup.sources.filter((s) => s !== d.src) : [...setup.sources, d.src];
    } else if (d.level) {
      setup.difficulty = d.level;
      online?.host.setDifficulty(d.level);
    } else if (d.act === 'add') {
      const used = new Set(setup.players.map((p) => p.name.toLowerCase()));
      const name = BOT_NAMES.find((b) => !used.has(b.toLowerCase())) || `Player ${setup.players.length + 1}`;
      setup.players.push({ name, isBot: true });
    } else if (d.act === 'add-bot') {
      return online.host.addBot();
    } else if (d.act === 'share') {
      const msg = await shareRoom(online.code);
      if (msg) el.querySelector('#share-msg').textContent = msg;
      return;
    } else if (d.act === 'mix') {
      setup.sources = [...new Set([...setup.sources, ...cats.filter((c) => typeof c.groups !== 'function').map((c) => c.id)])];
    } else if (d.act === 'back') {
      persist();
      if (online) {
        if (!confirm('Close this room? Anyone who joined will be sent home.')) return;
        await leaveHosting();
      }
      return home();
    } else if (d.act === 'new-deck') { persist(); return openBuilder(screen(), { onBack: setupScreen, startNew: true }); }
    else if (d.act === 'preview') return previewDeck();
    else if (d.act === 'start') return startGame(t);
    else return;
    persist();
    setupScreen();
  };
}

const htmlNode = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

function levelInfoHTML() {
  const lv = getDifficulty(setup.difficulty);
  const n = players().length;
  return `<p class="hint level-info">${esc(lv.blurb)}<br>
    <b>${lv.rounds(Math.max(n, MIN_PLAYERS))} rounds</b> for ${Math.max(n, MIN_PLAYERS)} players ·
    a BOOST scores <b>${lv.points} points</b> plus 1 for each round left.</p>`;
}

function previewDeck() {
  const v = validate();
  const count = Math.min(Math.max(v.n, 4), v.avail);
  const draw = () => generateDeck(v.pool, count).groups;
  const groupsHTML = (groups) => groups.map((g) => `
    <div class="preview-group">
      <div class="preview-head"><strong>${esc(g.title)}</strong><span>${esc(g.categoryLabel)}</span></div>
      <div class="preview-row">${cardsForGroup(g).map((c) => cardHTML(c)).join('')}</div>
    </div>`).join('');
  openModal({
    title: 'Deck preview',
    wide: true,
    body: `<p class="hint">Each row is one matching group: four cards that belong together, even when they look different.</p><div class="preview-list">${groupsHTML(draw())}</div>`,
    actions: '<button class="btn" data-act="reshuffle">Shuffle</button><button class="btn btn-primary" data-close>Done</button>',
    onMount(modal) {
      modal.addEventListener('click', (e) => {
        if (e.target.closest('[data-act="reshuffle"]')) modal.querySelector('.preview-list').innerHTML = groupsHTML(draw());
      });
    },
  });
}

/* ------------------------------------------------------------------ game */

/** Builds a deck for whatever seats the room has at the moment the game starts. */
function makeOnlineDeck(seats) {
  const pool = buildPool(setup.sources, ctx(seats), loadDecks());
  return { deck: generateDeck(pool, seats.length), deckLabel: deckLabel() };
}

async function startGame(button) {
  const v = validate();
  if (v.errs.length) return;
  persist();
  if (online) {
    const { store, code, host } = online;
    button.disabled = true;
    button.textContent = 'Dealing…';
    try {
      await host.startGame(makeOnlineDeck);
    } catch (e) {
      button.disabled = false;
      button.textContent = 'Start game';
      return openModal({ title: "Couldn't start", body: `<p>${esc(e.message || explain(e))}</p>` });
    }
    onSeatsChanged = () => {};
    startOnlineTable(screen(), {
      store, code, host,
      makeDeck: makeOnlineDeck,
      onLobby: () => { host.store.set(`boostRooms/${code}`, { status: 'lobby' }, true); setupScreen(); },
      onExit: () => { leaveHosting(); home(); },
    });
    return;
  }
  const deck = generateDeck(v.pool, v.n);
  startTable(screen(), {
    setup: structuredClone(setup),
    deck,
    deckLabel: deckLabel(),
    scores: loadScores(),
    scoreKey,
    onFinish: resultScreen,
    onQuit: setupScreen,
  });
}

function resultScreen({ winner, game, level }) {
  const el = screen();
  const passes = game.round - 1;
  const scores = loadScores();
  let gained = 0;
  if (winner) {
    gained = boostPoints(level.id, game.round, game.maxRounds);
    scores[scoreKey(winner.name)] = (scores[scoreKey(winner.name)] || 0) + gained;
    save('scores', scores);
  }
  btLocalResult({ winner, game, level, points: gained });
  const humanWon = winner && !winner.isBot;
  const lead = winner?.hand[0];
  const confetti = humanWon
    ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 36 }, (_, i) =>
        `<i style="--x:${(i * 37) % 100};--d:${(i % 7) * 0.12}s;--h:${(i * 47) % 360}"></i>`).join('')}</div>` : '';
  const board = (showGain = true) => scoreboardHTML(game.players
    .map((p) => ({ name: p.name, points: loadScores()[scoreKey(p.name)] || 0, gained: showGain && winner && p.id === winner.id ? gained : 0 }))
    .sort((a, b) => b.points - a.points), { title: 'Points', resettable: true });
  const title = !winner ? 'Out of rounds'
    : !humanWon ? `${esc(winner.name)} got there first`
    : winner.name.toLowerCase() === 'you' ? 'You win!' : `${esc(winner.name)} wins!`;
  el.innerHTML = `
  <div class="screen result">
    ${confetti}
    <main class="result-main">
      <p class="eyebrow">${level.label} · ${passes} pass${passes === 1 ? '' : 'es'}${winner ? ` · ${Math.max(0, game.maxRounds - game.round)} rounds to spare` : ''}</p>
      <h1 class="result-title">${title}</h1>
      ${winner
        ? `<p class="lede">All four cards from the <b>${esc(lead.title)}</b> group${lead.categoryLabel ? ` · ${esc(lead.categoryLabel)}` : ''} · <b class="gain">+${gained} points</b></p>
           <div class="result-hand">${winner.hand.map((c, i) => cardHTML(c, { className: 'flip-in', style: `--i:${i}` })).join('')}</div>`
        : `<p class="lede">Nobody collected four of a kind in ${game.maxRounds} rounds. It's a draw, so nobody scores.</p>`}
      <div id="board">${board()}</div>
      <section class="others">
        <h2>${winner ? 'Everyone else' : 'Final hands'}</h2>
        ${game.players.filter((p) => p.id !== winner?.id).map((p) => `
          <div class="other-row"><span class="other-name">${esc(p.name)}</span>
            <div class="other-cards">${p.hand.map((c) => cardHTML(c, { className: 'thumb' })).join('')}</div></div>`).join('')}
      </section>
      <div class="result-actions">
        <button class="btn btn-primary btn-lg block" data-act="again">Play again</button>
        <button class="btn block" data-act="setup">Change room</button>
      </div>
    </main>
  </div>`;
  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'again') startGame(e.target);
    else if (act === 'setup') setupScreen();
    else if (act === 'reset-scores' && confirm('Reset everyone\'s points to 0?')) {
      save('scores', {});
      el.querySelector('#board').innerHTML = board(false);
    }
  };
}
