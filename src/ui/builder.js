// Host deck builder: text, emojis, uploaded pictures or image URLs, custom categories,
// custom matching groups. Each group becomes exactly four cards.

import { listCategories, getFormat } from '../cards/registry.js';
import { cardHTML } from '../cards/render.js';
import { deckGroups, makeCard, cardsForGroup, THEMES } from '../engine/deck.js';
import { openModal } from './modal.js';
import { load, save } from '../storage.js';
import { esc, uid } from '../util.js';

const QUICK_EMOJI = ['🦁', '🐶', '🐱', '🦄', '🐙', '🦋', '🌵', '🌻', '🍕', '🍩', '🍉', '⚽', '🎲', '🎸', '🚀', '🚗',
  '🏰', '🌈', '⭐', '❤️', '🔥', '👑', '💎', '🎁', '😎', '🤖', '👻', '🧁'];

export const loadDecks = () => load('decks', []);
const newGroup = () => ({ id: uid('g'), title: '', category: '', description: '', items: [null, null, null, null] });

export function openBuilder(el, { onBack, startNew = false }) {
  if (startNew) editView(null); else listView();

  function listView() {
    const decks = loadDecks();
    el.innerHTML = `
    <div class="screen">
      <header class="bar">
        <button class="icon-btn" data-act="back" aria-label="Back">‹</button>
        <h1>Card decks</h1><span class="bar-spacer"></span>
      </header>
      <main class="scroll">
        <p class="lede">Make your own deck from words, emojis or pictures. Each matching group becomes four cards.</p>
        <button class="btn btn-primary block" data-act="new">＋ New deck</button>
        ${decks.length ? `<ul class="deck-list">${decks.map(deckRow).join('')}</ul>`
          : `<div class="empty">No decks yet. Your first one takes a minute.</div>`}
      </main>
    </div>`;
    el.onclick = (e) => {
      const t = e.target.closest('[data-act],[data-edit],[data-del]');
      if (!t) return;
      if (t.dataset.act === 'back') onBack();
      else if (t.dataset.act === 'new') editView(null);
      else if (t.dataset.edit) editView(loadDecks().find((d) => d.id === t.dataset.edit));
      else if (t.dataset.del) {
        const d = loadDecks().find((x) => x.id === t.dataset.del);
        if (d && confirm(`Delete “${d.name}”? This can't be undone.`)) {
          save('decks', loadDecks().filter((x) => x.id !== d.id));
          listView();
        }
      }
    };
  }

  function deckRow(d) {
    const groups = deckGroups(d);
    const cats = [...new Set(groups.map((g) => g.categoryLabel))].slice(0, 3).join(', ');
    const thumbs = groups.slice(0, 3).map((g) => cardHTML(cardsForGroup(g)[0], { className: 'thumb' })).join('');
    return `<li class="deck-item">
      <div class="deck-thumbs">${thumbs}</div>
      <div class="deck-meta"><strong>${esc(d.name)}</strong><span>${groups.length} group${groups.length === 1 ? '' : 's'} · ${groups.length * 4} cards${cats ? ` · ${esc(cats)}` : ''}</span></div>
      <div class="deck-actions">
        <button class="btn btn-small" data-edit="${esc(d.id)}">Edit</button>
        <button class="btn btn-small btn-ghost" data-del="${esc(d.id)}" aria-label="Delete ${esc(d.name)}">Delete</button>
      </div>
    </li>`;
  }

  function editView(deck) {
    const draft = deck ? structuredClone(deck)
      : { id: uid('deck'), name: '', groups: [newGroup(), newGroup()], createdAt: new Date().toISOString() };
    draft.groups.forEach((g) => { g.items = [0, 1, 2, 3].map((i) => g.items?.[i] || null); });

    const knownCats = () => [...new Set([
      ...listCategories().filter((c) => typeof c.groups !== 'function').map((c) => c.label),
      ...loadDecks().flatMap((d) => d.groups.map((g) => g.category)).filter(Boolean),
      ...draft.groups.map((g) => g.category).filter(Boolean),
    ])];

    function slotHTML(g, gi, si) {
      const item = g.items[si];
      if (!item) {
        return `<button type="button" class="slot slot-empty" data-slot="${gi}:${si}" aria-label="Add card ${si + 1}">
          <span>＋</span><small>${si === 0 ? 'Add' : 'Optional'}</small></button>`;
      }
      const styles = getFormat(item.kind).styles;
      const card = makeCard(
        { id: g.id, title: g.title || 'Untitled', categoryLabel: g.category || draft.name || 'Custom', icon: '⭐' },
        { item, theme: THEMES[(gi * 4 + si) % THEMES.length], style: styles[si % styles.length] }
      );
      return `<button type="button" class="slot" data-slot="${gi}:${si}" aria-label="Edit card ${si + 1}">${cardHTML(card)}</button>`;
    }

    function groupHTML(g, gi) {
      const filled = g.items.filter(Boolean).length;
      return `<section class="group-edit" data-g="${gi}">
        <div class="group-head">
          <span class="group-num">${gi + 1}</span>
          <input class="input" data-field="title" data-g="${gi}" value="${esc(g.title)}" placeholder="Group name, e.g. Lion" maxlength="28" aria-label="Group ${gi + 1} name">
          <button class="icon-btn" data-remove="${gi}" aria-label="Remove group ${gi + 1}" ${draft.groups.length <= 1 ? 'disabled' : ''}>🗑</button>
        </div>
        <div class="group-fields">
          <input class="input" data-field="category" data-g="${gi}" value="${esc(g.category)}" placeholder="Category (optional)" list="cat-list" maxlength="28" aria-label="Group ${gi + 1} category">
          <input class="input" data-field="description" data-g="${gi}" value="${esc(g.description)}" placeholder="Description (optional)" maxlength="60" aria-label="Group ${gi + 1} description">
        </div>
        <div class="slots">${[0, 1, 2, 3].map((si) => slotHTML(g, gi, si)).join('')}</div>
        <p class="hint">${filled === 0 ? 'Add at least one card. Empty slots repeat it in a new style.'
          : filled < 4 ? `${4 - filled} empty slot${4 - filled === 1 ? '' : 's'} will repeat your cards in new styles.`
          : 'Four cards, all in this group.'}</p>
      </section>`;
    }

    function render() {
      const scrollTop = el.querySelector('.scroll')?.scrollTop || 0;
      el.innerHTML = `
      <div class="screen">
        <header class="bar">
          <button class="icon-btn" data-act="cancel" aria-label="Back">‹</button>
          <h1>${deck ? 'Edit deck' : 'New deck'}</h1>
          <button class="btn btn-small btn-primary" data-act="save">Save</button>
        </header>
        <main class="scroll">
          <label class="field"><span>Deck name</span>
            <input class="input" id="deck-name" value="${esc(draft.name)}" placeholder="e.g. Family trip" maxlength="32"></label>
          <datalist id="cat-list">${knownCats().map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          ${draft.groups.map(groupHTML).join('')}
          <button class="btn block btn-dashed" data-act="add">＋ Add matching group</button>
          <p class="hint center">A game with N players uses N groups, so make at least as many groups as players.</p>
        </main>
      </div>`;
      el.querySelector('.scroll').scrollTop = scrollTop;
    }

    el.oninput = (e) => {
      const t = e.target;
      if (t.id === 'deck-name') draft.name = t.value;
      else if (t.dataset.field) draft.groups[+t.dataset.g][t.dataset.field] = t.value;
    };
    // Re-render on blur so slot previews pick up the new group name.
    el.onchange = (e) => { if (e.target.dataset.field === 'title') render(); };

    el.onclick = (e) => {
      const t = e.target.closest('[data-act],[data-slot],[data-remove]');
      if (!t) return;
      if (t.dataset.slot) {
        const [gi, si] = t.dataset.slot.split(':').map(Number);
        openSlotEditor(draft.groups[gi], si, (item) => { draft.groups[gi].items[si] = item; render(); });
      } else if (t.dataset.remove) {
        draft.groups.splice(+t.dataset.remove, 1); render();
      } else if (t.dataset.act === 'add') {
        draft.groups.push(newGroup()); render();
        el.querySelector(`[data-g="${draft.groups.length - 1}"] input`)?.focus();
      } else if (t.dataset.act === 'cancel') {
        listView();
      } else if (t.dataset.act === 'save') {
        const name = draft.name.trim();
        const groups = draft.groups
          .map((g) => ({ ...g, title: g.title.trim(), category: g.category.trim(), description: g.description.trim() }))
          .filter((g) => g.title && g.items.some(Boolean));
        if (!name) return alert('Give your deck a name.');
        if (!groups.length) return alert('Add at least one group with a name and one card.');
        const titles = groups.map((g) => g.title.toLowerCase());
        if (new Set(titles).size !== titles.length) return alert('Two groups have the same name. Each group needs its own name.');
        const dropped = draft.groups.length - groups.length;
        const out = { ...draft, name, groups, updatedAt: new Date().toISOString() };
        const all = loadDecks().filter((d) => d.id !== out.id);
        if (!save('decks', [out, ...all])) {
          return alert('Not enough storage on this device. Try smaller pictures or image links instead of uploads.');
        }
        if (dropped) alert(`${dropped} unfinished group${dropped === 1 ? ' was' : 's were'} left out.`);
        listView();
      }
    };
    render();
  }
}

/** Edit one card slot: emoji, text or picture (upload or link, e.g. an AI-generated image). */
function openSlotEditor(group, slotIndex, onSave) {
  const cur = group.items[slotIndex];
  let kind = cur?.kind || 'emoji';
  const values = { emoji: '', text: '', image: '' };
  if (cur) values[cur.kind] = cur.value;

  const body = `
    <div class="tabs" role="tablist">
      ${['emoji', 'text', 'image'].map((k) => `<button role="tab" class="tab" data-kind="${k}">${{ emoji: '😀 Emoji', text: 'Aa Text', image: '🖼 Picture' }[k]}</button>`).join('')}
    </div>
    <div class="slot-editor">
      <div class="slot-preview" aria-live="polite"></div>
      <div class="slot-panel" data-panel="emoji">
        <input class="input big" id="v-emoji" value="${esc(values.emoji)}" placeholder="Type or pick an emoji" maxlength="16" aria-label="Emoji">
        <div class="emoji-grid">${QUICK_EMOJI.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join('')}</div>
      </div>
      <div class="slot-panel" data-panel="text">
        <input class="input big" id="v-text" value="${esc(values.text)}" placeholder="A word, name, number or letter" maxlength="24" aria-label="Card text">
      </div>
      <div class="slot-panel" data-panel="image">
        <label class="upload"><input type="file" accept="image/*" id="v-file"><span>Upload a picture</span></label>
        <label class="field"><span>…or paste an image link (photos, AI-generated images)</span>
          <input class="input" id="v-url" value="${values.image.startsWith('data:') ? '' : esc(values.image)}" placeholder="https://…" inputmode="url"></label>
        <p class="hint" id="v-img-msg"></p>
      </div>
    </div>`;

  openModal({
    title: `Card ${slotIndex + 1} · ${group.title || 'Untitled group'}`,
    body,
    actions: `${cur ? '<button class="btn btn-ghost" data-act="clear">Remove card</button>' : '<span></span>'}
      <button class="btn btn-primary" data-act="ok">Done</button>`,
    onMount(modal, close) {
      const preview = modal.querySelector('.slot-preview');
      const sync = () => {
        modal.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', t.dataset.kind === kind));
        modal.querySelectorAll('.slot-panel').forEach((p) => { p.hidden = p.dataset.panel !== kind; });
        const v = values[kind].trim();
        const styles = getFormat(kind).styles;
        preview.innerHTML = v
          ? cardHTML(makeCard({ id: 'p', title: group.title || (kind === 'text' ? v : 'Untitled'), categoryLabel: group.category || 'Custom', icon: '⭐' },
              { item: { kind, value: v }, theme: THEMES[slotIndex], style: styles[slotIndex % styles.length] }))
          : `<div class="card-ghost">Preview</div>`;
      };
      modal.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-kind],[data-emoji],[data-act]');
        if (!t) return;
        if (t.dataset.kind) { kind = t.dataset.kind; sync(); }
        else if (t.dataset.emoji) { values.emoji = t.dataset.emoji; modal.querySelector('#v-emoji').value = t.dataset.emoji; sync(); }
        else if (t.dataset.act === 'clear') { onSave(null); close(); }
        else if (t.dataset.act === 'ok') {
          const v = values[kind].trim();
          onSave(v ? { kind, value: v } : null);
          close();
        }
      });
      modal.addEventListener('input', (e) => {
        if (e.target.id === 'v-emoji') values.emoji = e.target.value;
        if (e.target.id === 'v-text') values.text = e.target.value;
        if (e.target.id === 'v-url') values.image = e.target.value;
        sync();
      });
      modal.querySelector('#v-file').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        const msg = modal.querySelector('#v-img-msg');
        if (!file) return;
        try {
          msg.textContent = 'Preparing picture…';
          values.image = await fileToDataUrl(file);
          modal.querySelector('#v-url').value = '';
          msg.textContent = 'Picture ready.';
        } catch {
          msg.textContent = "That file couldn't be read as a picture.";
        }
        sync();
      });
      sync();
    },
  });
}

/** Shrinks uploads so a deck of pictures fits in browser storage. */
async function fileToDataUrl(file, max = 420) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}
