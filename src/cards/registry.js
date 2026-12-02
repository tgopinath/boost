// The card content registry.
//
// Two extension points, neither of which the game engine knows about:
//   • formats    – how a card's content is drawn (emoji, image, text, pattern, …)
//   • categories – where matching groups come from (Animals, Fruits, Player names, …)
//
// Add a new content type by calling registerFormat(); add a new category by calling
// registerCategory(). The engine only ever compares card.matchingGroupId.

const formats = new Map();
const categories = new Map();

/**
 * @param {{id:string, styles:string[], render:(card)=>string}} def
 *   styles: visual variants. The four cards in a group cycle through them, so the
 *   same group can look different from card to card.
 */
export function registerFormat(def) {
  if (!def?.id || typeof def.render !== 'function' || !def.styles?.length) {
    throw new Error('A format needs an id, at least one style and a render function');
  }
  formats.set(def.id, def);
}

export function getFormat(id) {
  return formats.get(id) || formats.get('text');
}

export const listFormats = () => [...formats.keys()];

/**
 * @param {{id:string, label:string, icon?:string, hint?:string,
 *          groups: Array|((ctx)=>Array)}} def
 *   Each group: { id, title, description?, items:[{kind, value}] } where kind is a
 *   registered format id. 1–4 items; they are repeated to make four cards.
 */
export function registerCategory(def) {
  if (!def?.id || !def.label) throw new Error('A category needs an id and a label');
  categories.set(def.id, def);
}

export const getCategory = (id) => categories.get(id);
export const listCategories = () => [...categories.values()];

/** Returns normalized groups for a category. ctx carries room data (player names, custom names). */
export function resolveGroups(categoryId, ctx = {}) {
  const cat = categories.get(categoryId);
  if (!cat) return [];
  const raw = typeof cat.groups === 'function' ? cat.groups(ctx) : cat.groups;
  return (raw || []).map((g) => normalizeGroup(g, cat));
}

export function normalizeGroup(g, cat = {}) {
  const items = (g.items || []).filter(
    (it) => it && formats.has(it.kind) && String(it.value ?? '').trim()
  );
  return {
    id: String(g.id),
    title: String(g.title || '').trim(),
    description: String(g.description || '').trim(),
    category: g.category || cat.id || 'custom',
    categoryLabel: g.categoryLabel || cat.label || 'Custom',
    icon: g.icon || cat.icon || '',
    items,
  };
}
