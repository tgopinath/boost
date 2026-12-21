// Shop items. Pure data: progress.js keeps the wallet, ui/shop.js draws the shop.
// Everything is bought with coins earned in play. No real money, no ads.
// Each slot has one free default that every player owns.

export const SLOTS = [
  { id: 'back', label: 'Card backs', blurb: 'The backs of everyone\'s cards at the table' },
  { id: 'table', label: 'Table themes', blurb: 'The felt in the middle of the table' },
  { id: 'frame', label: 'Avatar frames', blurb: 'A ring around your level badge and your seat in online rooms' },
];

/** Prices: 50 (the first buy, about three games in), 120, 200, 350 and 500 for the showpieces. */
export const ITEMS = [
  { id: 'back-classic', slot: 'back', name: 'Classic', price: 0 },
  { id: 'back-ember', slot: 'back', name: 'Ember', price: 50 },
  { id: 'back-lagoon', slot: 'back', name: 'Lagoon', price: 50 },
  { id: 'back-jungle', slot: 'back', name: 'Jungle', price: 120 },
  { id: 'back-candy', slot: 'back', name: 'Candy stripe', price: 200 },
  { id: 'back-gold', slot: 'back', name: 'Royal gold', price: 500 },

  { id: 'table-midnight', slot: 'table', name: 'Midnight', price: 0 },
  { id: 'table-emerald', slot: 'table', name: 'Emerald felt', price: 50 },
  { id: 'table-crimson', slot: 'table', name: 'Crimson', price: 120 },
  { id: 'table-ocean', slot: 'table', name: 'Deep ocean', price: 200 },
  { id: 'table-sunset', slot: 'table', name: 'Sunset', price: 350 },

  { id: 'frame-none', slot: 'frame', name: 'No frame', price: 0 },
  { id: 'frame-silver', slot: 'frame', name: 'Silver', price: 50 },
  { id: 'frame-mint', slot: 'frame', name: 'Mint glow', price: 120 },
  { id: 'frame-flame', slot: 'frame', name: 'Flame', price: 200 },
  { id: 'frame-rainbow', slot: 'frame', name: 'Rainbow', price: 350 },
  { id: 'frame-crown', slot: 'frame', name: 'Gold crown', price: 500 },
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export const getItem = (id) => BY_ID.get(id) || null;
export const itemsFor = (slot) => ITEMS.filter((i) => i.slot === slot);
/** The free item of each slot: { back: 'back-classic', table: 'table-midnight', frame: 'frame-none' } */
export const DEFAULTS = Object.fromEntries(SLOTS.map((s) => [s.id, ITEMS.find((i) => i.slot === s.id && i.price === 0).id]));
