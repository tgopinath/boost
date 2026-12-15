// Deck generation. Turns matching groups (from any source) into cards.
// Rule: N players → N matching groups → handSize × N cards (4 × N by default).

import { resolveGroups, normalizeGroup, getFormat } from '../cards/registry.js';
import { shuffle, uid, slug } from '../util.js';

export const CARDS_PER_GROUP = 4;
export const THEMES = ['sunset', 'ocean', 'forest', 'berry', 'sand', 'night', 'mint', 'coral'];

/** Host-made deck → normalized groups. Each group's category is whatever the host typed. */
export function deckGroups(deck) {
  return (deck.groups || []).map((g) => {
    const label = String(g.category || '').trim() || deck.name || 'Custom';
    return normalizeGroup(
      { ...g, id: `custom:${g.id}`, category: `custom-cat:${slug(label)}`, categoryLabel: label },
      { icon: '⭐' }
    );
  }).filter((g) => g.title && g.items.length);
}

/**
 * sources: category ids, or "deck:<id>" for host decks. Mixed selections are fine.
 * Returns one list of groups per source, so picking can interleave them.
 */
export function buildPool(sources, ctx = {}, decks = []) {
  return sources.map((sid) => {
    if (sid.startsWith('deck:')) {
      const d = decks.find((x) => `deck:${x.id}` === sid);
      return d ? deckGroups(d) : [];
    }
    return resolveGroups(sid, ctx);
  }).map((list) => list.filter((g) => g.title && g.items.length));
}

/** Picks up to n groups, round-robin across sources so mixed decks really mix. */
export function pickGroups(pool, n, rng = Math.random) {
  const lists = shuffle(pool.map((l) => shuffle(l, rng)).filter((l) => l.length), rng);
  const out = [];
  const ids = new Set();
  const titles = new Set(); // two groups that look the same would be unfair, even with different ids
  let progressed = true;
  while (out.length < n && progressed) {
    progressed = false;
    for (const list of lists) {
      while (list.length) {
        const g = list.shift();
        const t = g.title.toLowerCase();
        if (ids.has(g.id) || titles.has(t)) continue;
        ids.add(g.id); titles.add(t); out.push(g);
        progressed = true;
        break;
      }
      if (out.length >= n) break;
    }
  }
  return out;
}

export const availableGroups = (pool) => pickGroups(pool, Infinity, () => 0.5).length;

/** Builds one card. The card schema is content-agnostic. */
export function makeCard(group, { item, theme, style }) {
  const kind = item.kind;
  return {
    id: uid('card'),
    type: kind,                                   // format id: emoji | image | text | pattern | …
    title: group.title,
    description: group.description || '',
    imageUrl: kind === 'image' ? item.value : '',
    emoji: kind === 'emoji' ? item.value : '',
    icon: group.icon || '',
    content: kind === 'text' || kind === 'pattern' ? item.value : '',
    category: group.category,
    categoryLabel: group.categoryLabel,
    matchingGroupId: group.id,                    // the ONLY thing the engine matches on
    theme,
    style,
    createdAt: new Date().toISOString(),
  };
}

/** Exactly four cards per group. Fewer than four items repeat, each in a new style and theme. */
export function cardsForGroup(group, rng = Math.random, count = CARDS_PER_GROUP) {
  const themes = shuffle(THEMES, rng);
  const offset = Math.floor(rng() * 4);
  return Array.from({ length: count }, (_, i) => {
    const item = group.items[i % group.items.length];
    const styles = getFormat(item.kind).styles;
    return makeCard(group, { item, theme: themes[i % themes.length], style: styles[(i + offset) % styles.length] });
  });
}

/** perGroup is the hand size (3, 4 or 5): N players → N groups → perGroup × N cards. */
export function generateDeck(pool, playerCount, rng = Math.random, perGroup = CARDS_PER_GROUP) {
  const groups = pickGroups(pool, playerCount, rng);
  if (groups.length < playerCount) {
    throw new Error(`Need ${playerCount} matching groups, only ${groups.length} available`);
  }
  return { groups, cards: groups.flatMap((g) => cardsForGroup(g, rng, perGroup)) };
}
