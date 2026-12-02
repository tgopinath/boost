// Screens: home → room setup → table → result. Deck builder hangs off home and setup.

import { listCategories } from './cards/registry.js';
import { cardHTML } from './cards/render.js';
import { buildPool, availableGroups, generateDeck, cardsForGroup } from './engine/deck.js';
import { resolveGroups } from './cards/registry.js';
import { startTable } from './ui/table.js';
import { openBuilder, loadDecks } from './ui/builder.js';
import { openModal, HOW_TO_PLAY } from './ui/modal.js';
import { load, save } from './storage.js';
import { esc, initial, shuffle } from './util.js';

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
  speed: 'normal',
};

let root;
let setup;

export function boot(el) {
  root = el;
  setup = { ...structuredClone(DEFAULT_SETUP), ...load('setup', {}) };
  if (!Array.isArray(setup.players) || setup.players.length < MIN_PLAYERS) setup.players = structuredClone(DEFAULT_SETUP.players);
  if (!Array.isArray(setup.sources)) setup.sources = ['animals'];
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
const ctx = () => ({ playerNames: setup.players.map((p) => p.name.trim()).filter(Boolean), customNames: setup.customNames });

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
        <button class="btn btn-primary btn-lg block" data-act="play">New room</button>
        <button class="btn block" data-act="decks">Card decks</button>
        <button class="btn btn-ghost block" data-act="rules">How to play</button>
      </div>
    </main>
  </div>`;
  el.onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'play') setupScreen();
    else if (act === 'decks') openBuilder(screen(), { onBack: home });
    else if (act === 'rules') openModal({ title: 'How to play', body: HOW_TO_PLAY });
  };
}

/* ------------------------------------------------------------------ setup */

function validate() {
  const errs = [];
  const n = setup.players.length;
  const names = setup.players.map((p) => p.name.trim());
  if (names.some((x) => !x)) errs.push('Every player needs a name.');
  else if (new Set(names.map((x) => x.toLowerCase())).size !== n) errs.push('Each player needs a different name.');
  if (!setup.players.some((p) => !p.isBot)) errs.push('At least one player has to be human.');
  if (!setup.sources.length) errs.push('Pick at least one kind of card.');
  const pool = buildPool(setup.sources, ctx(), loadDecks());
  const avail = availableGroups(pool);
  if (setup.sources.length && avail < n) {
    errs.push(`This deck has ${avail} matching group${avail === 1 ? '' : 's'}. ${n} players need ${n}. Add more kinds of cards or remove a player.`);
  }
  return { errs, pool, n, avail };
}

function setupScreen() {
  const el = screen();
  const decks = loadDecks();
  const cats = listCategories();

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

  const chip = (id, icon, label, hint = '') => `
    <button type="button" class="chip" data-src="${esc(id)}" aria-pressed="${setup.sources.includes(id)}" ${hint ? `title="${esc(hint)}"` : ''}>
      <span class="chip-icon" aria-hidden="true">${esc(icon)}</span><span>${esc(label)}</span>
    </button>`;

  el.innerHTML = `
  <div class="screen">
    <header class="bar">
      <button class="icon-btn" data-act="back" aria-label="Back">‹</button>
      <h1>New room</h1><span class="bar-spacer"></span>
    </header>
    <main class="scroll">
      <section class="panel">
        <div class="panel-head"><h2>Players <span class="count">${setup.players.length}</span></h2>
          <button class="btn btn-small" data-act="add" ${setup.players.length >= MAX_PLAYERS ? 'disabled' : ''}>＋ Add</button></div>
        <ul class="players">${setup.players.map(playerRow).join('')}</ul>
        <p class="hint">More than one human? You'll pass the device between turns.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>Cards</h2>
          <button class="btn btn-small btn-ghost" data-act="mix">Mix everything</button></div>
        <p class="hint">Pick one or more. Picking several makes a mixed deck.</p>
        <div class="chips">${cats.map((c) => chip(c.id, c.icon, c.label, c.hint)).join('')}</div>
        ${setup.sources.includes('names') ? `
          <label class="field"><span>Custom names, separated by commas</span>
            <textarea class="input" id="custom-names" rows="2" placeholder="Amma, Appa, Kavya, Arjun">${esc(setup.customNames)}</textarea></label>` : ''}
        <div class="panel-head sub"><h3>Your decks</h3>
          <button class="btn btn-small" data-act="new-deck">＋ Create deck</button></div>
        ${decks.length ? `<div class="chips">${decks.map((d) => chip(`deck:${d.id}`, '⭐', d.name)).join('')}</div>`
          : '<p class="hint">Make a deck from your own words, emojis or pictures.</p>'}
      </section>

      <section class="panel">
        <h2>Bot speed</h2>
        <div class="seg wide" role="group" aria-label="Bot speed">
          ${['relaxed', 'normal', 'fast'].map((s) => `<button type="button" data-speed="${s}" aria-pressed="${setup.speed === s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}
        </div>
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
        <div class="summary-line"><b>${v.n} players</b> → <b>${v.n} matching groups</b> → <b>${v.n * 4} cards</b></div>
        <div class="summary-sub">${esc(deckLabel() || 'No cards picked')} · ${v.avail} group${v.avail === 1 ? '' : 's'} available</div>
        ${v.errs.map((x) => `<p class="error">${esc(x)}</p>`).join('')}
      </div>`;
    el.querySelector('[data-act="start"]').disabled = v.errs.length > 0;
    el.querySelector('[data-act="preview"]').disabled = v.avail === 0;
  };
  renderSummary();

  el.oninput = (e) => {
    const t = e.target;
    if (t.dataset.name !== undefined) {
      setup.players[+t.dataset.name].name = t.value;
      t.parentElement.querySelector('.avatar').textContent = initial(t.value);
    } else if (t.id === 'custom-names') setup.customNames = t.value;
    persist();
    renderSummary();
  };

  el.onclick = (e) => {
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.kind) {
      const [i, k] = d.kind.split(':');
      setup.players[+i].isBot = k === 'bot';
    } else if (d.drop) {
      setup.players.splice(+d.drop, 1);
    } else if (d.src) {
      setup.sources = setup.sources.includes(d.src) ? setup.sources.filter((s) => s !== d.src) : [...setup.sources, d.src];
    } else if (d.speed) {
      setup.speed = d.speed;
    } else if (d.act === 'add') {
      const used = new Set(setup.players.map((p) => p.name.toLowerCase()));
      const name = BOT_NAMES.find((b) => !used.has(b.toLowerCase())) || `Player ${setup.players.length + 1}`;
      setup.players.push({ name, isBot: true });
    } else if (d.act === 'mix') {
      setup.sources = [...new Set([...setup.sources, ...cats.filter((c) => typeof c.groups !== 'function').map((c) => c.id)])];
    } else if (d.act === 'back') { persist(); return home(); }
    else if (d.act === 'new-deck') { persist(); return openBuilder(screen(), { onBack: setupScreen, startNew: true }); }
    else if (d.act === 'preview') return previewDeck();
    else if (d.act === 'start') return startGame();
    else return;
    persist();
    setupScreen();
  };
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

function startGame() {
  const v = validate();
  if (v.errs.length) return;
  persist();
  const deck = generateDeck(v.pool, v.n);
  startTable(screen(), {
    setup: structuredClone(setup),
    deck,
    deckLabel: deckLabel(),
    onFinish: resultScreen,
    onQuit: setupScreen,
  });
}

function resultScreen({ winner, game }) {
  const el = screen();
  const humanWon = !winner.isBot;
  const lead = winner.hand[0];
  const passes = game.round - 1;
  const confetti = humanWon
    ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 36 }, (_, i) =>
        `<i style="--x:${(i * 37) % 100};--d:${(i % 7) * 0.12}s;--h:${(i * 47) % 360}"></i>`).join('')}</div>` : '';
  el.innerHTML = `
  <div class="screen result">
    ${confetti}
    <main class="result-main">
      <p class="eyebrow">${passes} pass${passes === 1 ? '' : 'es'}</p>
      <h1 class="result-title">${esc(winner.name)} ${!humanWon ? 'got there first' : winner.name.toLowerCase() === 'you' ? 'win!' : 'wins!'}</h1>
      <p class="lede">All four cards from the <b>${esc(lead.title)}</b> group${lead.categoryLabel ? ` · ${esc(lead.categoryLabel)}` : ''}</p>
      <div class="result-hand">${winner.hand.map((c, i) => cardHTML(c, { className: 'flip-in', style: `--i:${i}` })).join('')}</div>
      <section class="others">
        <h2>Everyone else</h2>
        ${game.players.filter((p) => p.id !== winner.id).map((p) => `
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
    if (act === 'again') startGame();
    else if (act === 'setup') setupScreen();
  };
}
