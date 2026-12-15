// Special action cards (a house rule, off by default).
// They sit in a separate action slot next to your hand, so they never count toward a BOOST.
// You use one together with your pick; after use it travels left to the next free slot.

export const SPECIALS = {
  swap: {
    id: 'swap', label: 'Swap', icon: '🔀', needsCard: true,
    blurb: 'Instead of passing, trade your picked card for a random card from the player on your left.',
  },
  skip: {
    id: 'skip', label: 'Skip', icon: '⏭️', needsCard: false,
    blurb: 'Sit out one pass. You keep all your cards and the others pass around you.',
  },
  freeze: {
    id: 'freeze', label: 'Freeze', icon: '❄️', needsCard: true,
    blurb: 'Pass as usual, and the player on your left can’t call BOOST next round.',
  },
};
export const SPECIAL_IDS = Object.keys(SPECIALS);
export const getSpecial = (id) => SPECIALS[id] || null;

/** Online moves carry an action inside the pick field: "act:<id>:<cardId>". */
export const encodePick = (cardId, action) => (action ? `act:${action}:${cardId || ''}` : cardId);

export function decodePick(s) {
  if (typeof s !== 'string' || !s) return { cardId: null, action: null };
  const m = /^act:(swap|skip|freeze):(.*)$/.exec(s);
  return m ? { action: m[1], cardId: m[2] || null } : { cardId: s, action: null };
}

/** Short lines for what happened in the last pass, from one player's point of view. */
export function eventText(ev, meId, nameOf) {
  const by = ev.by === meId ? 'You' : nameOf(ev.by);
  const target = ev.target === meId ? 'you' : nameOf(ev.target);
  if (ev.type === 'freeze') return `${by} froze ${target}. No BOOST for ${ev.target === meId ? 'you' : 'them'} this round.`;
  if (ev.type === 'swap') return `${by} swapped a card with ${target}.`;
  if (ev.type === 'skip') return `${by} sat out the pass.`;
  return '';
}
