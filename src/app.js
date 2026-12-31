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
import {
  normalizeRules, ruleErrors, rulesSummary, roundsFor, isTeams, isTournament, isSeries, seriesNeed,
  teamOf, teamKey, TEAM_NAMES, TEAM_ICONS,
} from './engine/rules.js';
import { createSeries, createKnockout, nextMatch, recordMatch, recordSeries, simulateDuel } from './engine/tournament.js';
import { seeded } from './engine/rng.js';
import { scoreboardHTML } from './ui/table-view.js';
import { rulesScreen } from './ui/rules-screen.js';
import { profileScreen } from './ui/profile.js';
import { shopScreen } from './ui/shop.js';
import { confettiHTML, levelChipHTML, coinChipHTML, xpHTML, toast, tourneyHTML } from './ui/extras.js';
import { getProgress, claimDailyBonus, recordGame, recordDaily, coinBalance } from './progress.js';
import { dailyConfig, utcDay, shareText } from './daily.js';
import { esc, initial, shuffle } from './util.js';
import { btDailyWin, btLocalResult, btTrophy } from './baniantree.js';
import { ranksScreen } from './ui/ranks.js';
import { signinScreen } from './ui/signin.js';
import { clubsScreen } from './ui/clubs.js';
import { giftsScreen } from './ui/gifts.js';
import { loginChoice } from './account.js';
import { giftInbox, myClubRef } from './social.js';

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
  rules: normalizeRules(),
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
  setup.rules = normalizeRules(setup.rules);

  // Join links look like ?room=ABCDE
  const params = new URLSearchParams(location.search);
  const code = normalizeCode(params.get('room'));
  if (code) {
    params.delete('room');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
    return joinFlow(code);
  }
  // First visit on BOOST's own site or in the app: guest or Google. Inside the games site
  // (an iframe) the site's account already covers it.
  if (!loginChoice() && window.parent === window) return signinScreen(screen(), { onDone: home });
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
  const bonus = claimDailyBonus();
  const prog = getProgress();
  const daily = dailyConfig();
  const today = prog.daily.results[daily.dateKey];
  const dailyState = !today ? 'Not played yet'
    : today.won ? `Won in ${today.rounds} round${today.rounds === 1 ? '' : 's'} ✓` : `Played ${today.tries || 1}×, no BOOST yet`;
  el.innerHTML = `
  <div class="screen home">
    <div class="home-top">${coinChipHTML(coinBalance())}${levelChipHTML(prog.xp, { streak: prog.streak })}</div>
    <main class="home-main">
      <div class="fan" aria-hidden="true">${fan.map((c, i) => cardHTML(c, { style: `--i:${i}` })).join('')}</div>
      <h1 class="logo">BOOST</h1>
      <p class="tagline">Collect four of a kind. Shout BOOST first.</p>
      <div class="home-actions">
        <button class="btn btn-primary btn-lg block" data-act="host">Host online room</button>
        <button class="btn block" data-act="join">Join with a code</button>
        <button class="btn block" data-act="play">Play on this device</button>
        <button class="daily-card ${today?.won ? 'is-done' : ''}" data-act="daily">
          <span class="daily-icon" aria-hidden="true">📅</span>
          <span class="daily-text"><b>Daily challenge #${daily.number}</b>
            <small>${esc(sourceLabel(daily.sources[0]))} · ${esc(daily.twist.label)} · ${esc(getDifficulty(daily.difficulty).label)}</small>
            <small class="daily-state">${esc(dailyState)}</small></span>
          <span class="daily-go" aria-hidden="true">›</span>
        </button>
        <div class="home-row">
          <button class="btn btn-ghost" data-act="decks">Card decks</button>
          <button class="btn btn-ghost" data-act="rules">How to play</button>
        </div>
        <button class="btn btn-ghost block" data-act="ranks">🏆 Leaderboards</button>
        <div class="home-row">
          <button class="btn btn-ghost" data-act="clubs">👥 ${myClubRef() ? esc(myClubRef().name) : 'Clubs'}</button>
          <button class="btn btn-ghost" data-act="gifts">🎁 Gifts <span class="count gift-count" id="gift-count" hidden></span></button>
        </div>
      </div>
    </main>
  </div>`;
  if (bonus) {
    toast(`<b>Daily bonus +${bonus.bonus} XP · +${bonus.coins} coins</b>${bonus.streak > 1 ? ` · ${bonus.streak}-day streak 🔥` : ''}${bonus.leveledUp ? ` · Level ${bonus.level}!` : ''}`);
    if (bonus.streak >= 7) btTrophy('week-streak', 'Seven-day streak', '📆');
    levelTrophies(bonus.level);
  }
  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'play') setupScreen();
    else if (act === 'host') hostFlow();
    else if (act === 'join') joinFlow('');
    else if (act === 'daily') startDaily();
    else if (act === 'profile') profileScreen(screen(), { onBack: home, onShop: () => shopScreen(screen(), { onBack: home }) });
    else if (act === 'shop') shopScreen(screen(), { onBack: home });
    else if (act === 'decks') openBuilder(screen(), { onBack: home });
    else if (act === 'rules') openModal({ title: 'How to play', body: HOW_TO_PLAY });
    else if (act === 'ranks') ranksScreen(screen(), { onBack: home });
    else if (act === 'clubs') openClubs();
    else if (act === 'gifts') openGifts();
  };
  // Gifts waiting for you: a badge on the Gifts button (only once signed in; never blocks home).
  if (loginChoice() && navigator.onLine !== false) {
    giftInbox().then((g) => {
      const b = el.querySelector('#gift-count');
      if (b && g.length) { b.textContent = g.length; b.hidden = false; b.closest('button').setAttribute('aria-label', `Gifts, ${g.length} waiting`); }
    }).catch(() => {});
  }
}

function openClubs() { clubsScreen(screen(), { onBack: home, onGifts: openGifts }); }
function openGifts() { giftsScreen(screen(), { onBack: home, onClubs: openClubs }); }

function levelTrophies(level) {
  if (level >= 5) btTrophy('level-5', 'Level 5', '⭐');
  if (level >= 10) btTrophy('level-10', 'Level 10', '🌟');
  if (level >= 20) btTrophy('level-20', 'Level 20', '💫');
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
    const host = new RoomHost(store, code, { hostName, difficulty: setup.difficulty, rules: setup.rules });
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
  errs.push(...ruleErrors(setup.rules, n));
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
        <div class="panel-head"><h2>House rules</h2>
          <button class="btn btn-small" data-act="house-rules">Change</button></div>
        <p class="hint rules-line">${esc(rulesSummary(setup.rules))}</p>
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
        <div class="summary-line"><b>${v.n} player${v.n === 1 ? '' : 's'}</b> → <b>${v.n} matching group${v.n === 1 ? '' : 's'}</b> → <b>${v.n * setup.rules.handSize} cards</b></div>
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
    else if (d.act === 'house-rules') {
      persist();
      return rulesScreen(screen(), {
        rules: setup.rules,
        n: players().length,
        onDone: (r) => { setup.rules = r; persist(); online?.host.setRules(r); setupScreen(); },
      });
    }
    else if (d.act === 'start') return startGame(t);
    else return;
    persist();
    setupScreen();
  };
}

const htmlNode = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

function levelInfoHTML() {
  const lv = getDifficulty(setup.difficulty);
  const n = Math.max(players().length, MIN_PLAYERS);
  return `<p class="hint level-info">${esc(lv.blurb)}<br>
    <b>${roundsFor(lv, n, setup.rules)} rounds</b> for ${n} players ·
    a BOOST scores <b>${lv.points} points</b> plus 1 for each round left.</p>`;
}

function previewDeck() {
  const v = validate();
  const count = Math.min(Math.max(v.n, 4), v.avail);
  const draw = () => generateDeck(v.pool, count).groups;
  const groupsHTML = (groups) => groups.map((g) => `
    <div class="preview-group">
      <div class="preview-head"><strong>${esc(g.title)}</strong><span>${esc(g.categoryLabel)}</span></div>
      <div class="preview-row" style="--n:${setup.rules.handSize}">${cardsForGroup(g, Math.random, setup.rules.handSize).map((c) => cardHTML(c)).join('')}</div>
    </div>`).join('');
  openModal({
    title: 'Deck preview',
    wide: true,
    body: `<p class="hint">Each row is one matching group: ${setup.rules.handSize} cards that belong together, even when they look different.</p><div class="preview-list">${groupsHTML(draw())}</div>`,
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
function makeOnlineDeck(seats, rules = setup.rules) {
  const pool = buildPool(setup.sources, ctx(seats), loadDecks());
  return { deck: generateDeck(pool, seats.length, Math.random, rules.handSize), deckLabel: deckLabel() };
}

/* Local match (target score) and tournament state. The match survives reloads. */
let match = (() => { const m = load('match', null); return m && typeof m === 'object' && m.scores ? m : { target: 0, scores: {}, over: false }; })();
let tour = null;           // local series or knockout, for the current room
let autoLines = [];        // bot-against-bot knockout results to show
const saveMatch = () => save('match', match);
const resetMatch = (target = setup.rules.target) => { match = { target, scores: {}, over: false }; saveMatch(); };

/** Score key for a seat: the player's name, or their team in 2v2. */
function keyForSeat(list, seat, teams) {
  if (!teams) return scoreKey(list[seat].name);
  return teamKey(scoreKey(list[seat % 2].name), scoreKey(list[(seat % 2) + 2].name));
}
const teamLabel = (list, t) => `${TEAM_ICONS[t]} ${TEAM_NAMES[t]}: ${list[t].name.trim()} + ${list[t + 2].name.trim()}`;

async function startGame(button) {
  const v = validate();
  if (v.errs.length) return;
  persist();
  if (online) {
    const { store, code, host } = online;
    button.disabled = true;
    button.textContent = 'Dealing…';
    try {
      host.setRules(setup.rules);
      host.resetTournament();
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
      onLobby: () => { host.toLobby(); setupScreen(); },
      onExit: () => { leaveHosting(); home(); },
    });
    return;
  }
  // A fresh start from room setup: new tournament, and a new match if the target changed.
  tour = null;
  autoLines = [];
  if (match.over || match.target !== setup.rules.target) resetMatch();
  nextLocalGame();
}

/** Starts the next local game: a plain game, the next series game, or the next knockout match. */
function nextLocalGame() {
  const v = validate();
  if (v.errs.length) return setupScreen();
  const rules = setup.rules;
  if (match.over) resetMatch();
  if (isTournament(rules) && (!tour || tour.champion)) {
    const entrants = setup.players.map((p) => ({ key: scoreKey(p.name), name: p.name.trim(), isBot: !!p.isBot }));
    tour = isSeries(rules) ? createSeries(entrants, seriesNeed(rules)) : createKnockout(entrants);
    autoLines = [];
  }
  if (tour?.kind === 'knockout') return knockoutScreen();
  playLocal(setup.players, v.pool, null);
}

function playLocal(list, pool, current) {
  const rules = setup.rules;
  const teams = isTeams(rules, list.length);
  const deck = generateDeck(pool, list.length, Math.random, rules.handSize);
  const pointsOf = (p) => {
    const key = keyForSeat(list, p.seat, teams);
    return rules.target ? match.scores[key] || 0 : loadScores()[key] || 0;
  };
  startTable(screen(), {
    setup: { ...structuredClone(setup), players: structuredClone(list) },
    deck,
    deckLabel: deckLabel(),
    rules,
    teams,
    pointsOf,
    title: current ? `Knockout · ${deckLabel()}` : '',
    onFinish: (r) => resultScreen({ ...r, list, teams, current }),
    onQuit: setupScreen,
  });
}

/** Plays out bot-against-bot knockout games, then shows the bracket and the next match. */
function knockoutScreen() {
  const rules = setup.rules;
  const level = getDifficulty(setup.difficulty);
  const byKey = (k) => setup.players.find((p) => scoreKey(p.name) === k);
  for (let m = nextMatch(tour); m && tour.entrants[m.a].isBot && tour.entrants[m.b].isBot; m = nextMatch(tour)) {
    const duo = [byKey(m.a), byKey(m.b)];
    const duelPool = buildPool(setup.sources, ctx(duo), loadDecks());
    const w = simulateDuel(m.a, m.b, {
      makeCards: () => generateDeck(duelPool, 2, Math.random, rules.handSize).cards,
      maxRounds: roundsFor(level, 2, rules), handSize: rules.handSize,
    });
    recordMatch(tour, m.r, m.m, w);
    autoLines.push(`${tour.entrants[w].name} beat ${tour.entrants[w === m.a ? m.b : m.a].name} (bots, played instantly)`);
  }
  const m = nextMatch(tour);
  const el = screen();
  const meKeys = setup.players.filter((p) => !p.isBot).map((p) => scoreKey(p.name));
  const champ = tour.champion && tour.entrants[tour.champion];
  el.innerHTML = `
  <div class="screen result">
    ${champ && !champ.isBot ? confettiHTML() : ''}
    <header class="bar"><button class="icon-btn" data-act="setup" aria-label="Back to room">‹</button><h1>Knockout</h1><span class="bar-spacer"></span></header>
    <main class="result-main">
      ${champ ? `<p class="eyebrow">Champion</p><h1 class="result-title">🏆 ${esc(champ.name)}</h1>` : ''}
      ${tourneyHTML(tour, { meKeys, current: m })}
      ${autoLines.length ? `<p class="hint">${autoLines.map(esc).join('<br>')}</p>` : ''}
      <div class="result-actions">
        ${m ? `<button class="btn btn-primary btn-lg block" data-act="play-match">Play: ${esc(tour.entrants[m.a].name)} vs ${esc(tour.entrants[m.b].name)}</button>`
          : '<button class="btn btn-primary btn-lg block" data-act="new-tour">New knockout</button>'}
        <button class="btn block" data-act="setup">Change room</button>
      </div>
    </main>
  </div>`;
  autoLines = [];
  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'play-match' && m) {
      const duo = [byKey(m.a), byKey(m.b)];
      playLocal(duo, buildPool(setup.sources, ctx(duo), loadDecks()), m);
    } else if (act === 'new-tour') { tour = null; nextLocalGame(); }
    else if (act === 'setup') setupScreen();
  };
}

function resultScreen({ winner, game, level, rules, list, teams, current }) {
  const el = screen();
  const passes = game.round - 1;
  const scores = loadScores();
  const humans = game.players.filter((p) => !p.isBot);
  const winTeam = winner && teams ? teamOf(winner.seat) : null;
  const humanWon = !!winner && (!winner.isBot || (teams && humans.some((h) => teamOf(h.seat) === winTeam)));
  let gained = 0;
  let key = null;
  if (winner) {
    gained = boostPoints(level.id, game.round, game.maxRounds);
    key = keyForSeat(list, winner.seat, teams);
    scores[key] = (scores[key] || 0) + gained;
    save('scores', scores);
  }
  // Target score: the match ends when someone reaches it.
  let matchWon = false;
  if (rules.target && winner) {
    match.scores[key] = (match.scores[key] || 0) + gained;
    if (match.scores[key] >= rules.target) { match.over = true; matchWon = true; }
    saveMatch();
  }
  // Tournaments.
  let tourLine = '';
  if (tour?.kind === 'series') {
    recordSeries(tour, winner ? scoreKey(winner.name) : null);
  } else if (tour?.kind === 'knockout' && current) {
    if (winner) recordMatch(tour, current.r, current.m, scoreKey(winner.name));
    else tourLine = 'A draw. The match will be replayed.';
  }
  const champ = tour?.champion ? tour.entrants[tour.champion] : null;
  const humanChamp = !!champ && !champ.isBot;
  btLocalResult({ winner, game, level, points: gained, iWon: humanWon });
  if (humanWon && teams) btTrophy('team-win', '2v2 team win', '🤝');
  if (matchWon && humanWon) btTrophy('match-win', `Match to ${rules.target}`, '🎯');
  if (humanChamp && tour?.kind === 'series') btTrophy('series-win', 'Series won', '🥇');
  if (humanChamp) btTrophy('champion', 'Tournament champion', '🏆');
  const xp = recordGame({ won: humanWon, draw: !winner, points: gained, matchWon: matchWon && humanWon, champion: humanChamp });
  levelTrophies(xp.level);

  const lead = winner?.hand[0];
  const nameOfKey = (k) => {
    if (!k.startsWith('team:')) return list.find((p) => scoreKey(p.name) === k)?.name || k;
    return [0, 1].map((t) => teamLabel(list, t)).find((_, t) => keyForSeat(list, t, true) === k) || 'Team';
  };
  const board = (showGain = true) => {
    const keys = teams ? [0, 1].map((t) => keyForSeat(list, t, true)) : list.map((p) => scoreKey(p.name));
    const src = rules.target ? match.scores : loadScores();
    return scoreboardHTML(keys.map((k) => ({ name: nameOfKey(k), points: src[k] || 0, gained: showGain && k === key ? gained : 0 }))
      .sort((a, b) => b.points - a.points), {
      title: rules.target ? `Match to ${rules.target}` : teams ? 'Team points' : 'Points',
      resettable: true,
      note: matchWon ? `<b>${esc(nameOfKey(key))}</b> reached ${rules.target} and wins the match.` : '',
    });
  };
  const winnerName = teams && winner ? `${TEAM_ICONS[winTeam]} Team ${TEAM_NAMES[winTeam]}` : winner ? esc(winner.name) : '';
  const title = !winner ? 'Out of rounds'
    : champ ? (humanChamp ? `${esc(champ.name)} takes it!` : `${esc(champ.name)} takes it`)
    : matchWon ? `${teams ? winnerName : esc(winner.name)} wins the match!`
    : teams ? `${winnerName} ${humanWon ? 'wins!' : 'got there first'}`
    : !humanWon ? `${esc(winner.name)} got there first`
    : winner.name.toLowerCase() === 'you' ? 'You win!' : `${esc(winner.name)} wins!`;
  const again = tour && !tour.champion ? (tour.kind === 'knockout' ? 'Next match' : 'Next game')
    : tour ? (tour.kind === 'knockout' ? 'New knockout' : 'New series')
    : matchWon ? 'New match' : 'Play again';
  const meKeys = humans.map((p) => scoreKey(p.name));
  el.innerHTML = `
  <div class="screen result">
    ${humanWon || humanChamp ? confettiHTML() : ''}
    <main class="result-main">
      <p class="eyebrow">${level.label} · ${passes} pass${passes === 1 ? '' : 'es'}${winner ? ` · ${Math.max(0, game.maxRounds - game.round)} rounds to spare` : ''}</p>
      <h1 class="result-title">${title}</h1>
      ${winner
        ? `<p class="lede">${teams ? `${esc(winner.name)} collected all` : 'All'} ${rules.handSize} cards from the <b>${esc(lead.title)}</b> group${lead.categoryLabel ? ` · ${esc(lead.categoryLabel)}` : ''} · <b class="gain">+${gained} points</b></p>
           <div class="result-hand" style="--n:${rules.handSize}">${winner.hand.map((c, i) => cardHTML(c, { className: 'flip-in', style: `--i:${i}` })).join('')}</div>`
        : `<p class="lede">Nobody collected ${rules.handSize} of a kind in ${game.maxRounds} rounds. It's a draw, so nobody scores.</p>`}
      ${tourLine ? `<p class="hint">${esc(tourLine)}</p>` : ''}
      ${tour ? tourneyHTML(tour, { meKeys }) : ''}
      ${xpHTML(xp, { shop: !tour && !rules.target })}
      <div id="board">${board()}</div>
      <section class="others">
        <h2>${winner ? 'Everyone else' : 'Final hands'}</h2>
        ${game.players.filter((p) => p.id !== winner?.id).map((p) => `
          <div class="other-row"><span class="other-name">${esc(p.name)}</span>
            <div class="other-cards">${p.hand.map((c) => cardHTML(c, { className: 'thumb' })).join('')}</div></div>`).join('')}
      </section>
      <div class="result-actions">
        <button class="btn btn-primary btn-lg block" data-act="again">${again}</button>
        <button class="btn block" data-act="setup">Change room</button>
      </div>
    </main>
  </div>`;
  if (xp.leveledUp) toast(`<b>Level ${xp.level}!</b> Keep going.`);
  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'again') nextLocalGame();
    else if (act === 'setup') setupScreen();
    else if (act === 'shop') shopScreen(screen(), { onBack: setupScreen });
    else if (act === 'reset-scores' && confirm(rules.target ? 'Start the match again from 0?' : 'Reset everyone\'s points to 0?')) {
      if (rules.target) resetMatch(); else save('scores', {});
      el.querySelector('#board').innerHTML = board(false);
    }
  };
}

/* ------------------------------------------------------------------ daily challenge */

function startDaily() {
  const cfg = dailyConfig(utcDay());
  const me = load('onlineName', '') || setup.players.find((p) => !p.isBot)?.name?.trim() || 'You';
  const list = [{ name: me, isBot: false }, ...cfg.bots.map((name) => ({ name, isBot: true }))];
  const pool = buildPool(cfg.sources, ctx(list), []);
  const deck = generateDeck(pool, list.length, seeded(cfg.seed), cfg.rules.handSize);
  startTable(screen(), {
    setup: { players: list, difficulty: cfg.difficulty },
    deck,
    deckLabel: sourceLabel(cfg.sources[0]),
    rules: cfg.rules,
    rng: seeded(`${cfg.seed}:game`),
    title: `Daily #${cfg.number} · ${cfg.twist.label}`,
    onFinish: (r) => dailyResult(cfg, r),
    onQuit: home,
  });
}

function dailyResult(cfg, { winner, game, level }) {
  const el = screen();
  const won = !!winner && !winner.isBot;
  const points = winner ? boostPoints(level.id, game.round, game.maxRounds) : 0;
  const res = recordDaily(cfg.dateKey, { won, rounds: game.round, points: won ? points : 0 });
  const xp = { ...res, lines: [...res.lines] };
  const g = recordGame({ won, draw: !winner, points: won ? points : 0 });
  xp.lines.push(...g.lines);
  xp.xp = g.xp; xp.level = g.level; xp.leveledUp = res.leveledUp || g.leveledUp;
  xp.coins = res.coins + g.coins; xp.coinLines = [...res.coinLines, ...g.coinLines]; xp.balance = g.balance;
  if (won) { btTrophy('daily-win', 'Daily challenge won', '📅'); btDailyWin(cfg.dateKey, game.round); }
  if (res.streak >= 3) btTrophy('daily-streak', 'Three dailies in a row', '🗓️');
  levelTrophies(xp.level);
  const best = res.best;
  el.innerHTML = `
  <div class="screen result">
    ${won ? confettiHTML() : ''}
    <main class="result-main">
      <p class="eyebrow">Daily #${cfg.number} · ${esc(cfg.twist.label)} · ${esc(level.label)}</p>
      <h1 class="result-title">${won ? `BOOST in ${game.round} round${game.round === 1 ? '' : 's'}!` : winner ? `${esc(winner.name)} got there first` : 'Out of rounds'}</h1>
      ${winner ? `<div class="result-hand" style="--n:${cfg.rules.handSize}">${winner.hand.map((c, i) => cardHTML(c, { className: 'flip-in', style: `--i:${i}` })).join('')}</div>` : ''}
      <p class="lede">Today's best: ${best?.won ? `<b>won in ${best.rounds} rounds</b>` : 'no win yet'} · ${best?.tries || 1} tr${(best?.tries || 1) === 1 ? 'y' : 'ies'}${res.streak > 1 ? ` · ${res.streak} daily wins in a row` : ''}</p>
      <p class="hint">Everyone gets the same deck and deal today. A new challenge starts at midnight UTC.</p>
      ${xpHTML(xp)}
      <div class="result-actions">
        <button class="btn btn-primary btn-lg block" data-act="share">Share result</button>
        <button class="btn block" data-act="retry">Try again</button>
        <button class="btn btn-ghost block" data-act="ranks">Today's leaderboard</button>
        <button class="btn btn-ghost block" data-act="home">Home</button>
      </div>
    </main>
  </div>`;
  if (xp.leveledUp) toast(`<b>Level ${xp.level}!</b>`);
  el.onclick = async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'retry') startDaily();
    else if (act === 'home') home();
    else if (act === 'ranks') ranksScreen(screen(), { onBack: home, board: 'boost-daily' });
    else if (act === 'shop') shopScreen(screen(), { onBack: home });
    else if (act === 'share') {
      const text = shareText(cfg, best);
      const url = location.origin + location.pathname;
      try {
        if (navigator.share) { await navigator.share({ title: 'BOOST daily', text, url }); return; }
      } catch (ex) { if (ex?.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Copied. Paste it to your friends.'); } catch { toast(esc(text)); }
    }
  };
}
