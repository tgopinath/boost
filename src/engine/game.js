// The BOOST rules engine. It knows nothing about what a card shows: it only reads
// card.id and card.matchingGroupId, so any content format works without changes here.

import { shuffle } from '../util.js';

export const HAND_SIZE = 4;

export function canBoost(hand) {
  return Array.isArray(hand) && hand.length === HAND_SIZE &&
    hand.every((c) => c.matchingGroupId === hand[0].matchingGroupId);
}

export function groupCounts(hand) {
  const m = new Map();
  for (const c of hand) m.set(c.matchingGroupId, (m.get(c.matchingGroupId) || 0) + 1);
  return m;
}

export const bestSet = (hand) => Math.max(0, ...groupCounts(hand).values());

export class BoostGame {
  /** maxRounds: the game is a draw if nobody has called BOOST by the end of that round (0 = no limit). */
  constructor({ players, cards, rng = Math.random, maxRounds = 0 }) {
    if (cards.length !== players.length * HAND_SIZE) {
      throw new Error(`Deck needs ${players.length * HAND_SIZE} cards, got ${cards.length}`);
    }
    this.rng = rng;
    this.players = players.map((p, seat) => ({ ...p, seat, hand: [], pick: null, received: null, target: null }));
    this.round = 1;
    this.phase = 'select';
    this.winner = null;
    this.draw = false;
    this.maxRounds = maxRounds;
    this.deal(cards);
  }

  /** Random deal, four each. Re-deals so nobody starts with BOOST already. */
  deal(cards) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const s = shuffle(cards, this.rng);
      this.players.forEach((p, i) => { p.hand = s.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE); });
      if (!this.players.some((p) => canBoost(p.hand))) return;
    }
  }

  player(id) { return this.players.find((p) => p.id === id); }
  nextOf(id) { const p = this.player(id); return this.players[(p.seat + 1) % this.players.length]; }
  prevOf(id) { const n = this.players.length; const p = this.player(id); return this.players[(p.seat - 1 + n) % n]; }

  pick(id, cardId) {
    if (this.phase !== 'select') return false;
    const p = this.player(id);
    if (!p || !p.hand.some((c) => c.id === cardId)) return false;
    p.pick = cardId;
    return true;
  }

  get allPicked() { return this.players.every((p) => p.pick); }

  /** In the last round nobody passes: once everyone has picked, the game ends. */
  get isLastRound() { return this.maxRounds > 0 && this.round >= this.maxRounds; }
  get roundsLeft() { return this.maxRounds > 0 ? Math.max(0, this.maxRounds - this.round + 1) : Infinity; }

  endInDraw() {
    if (this.phase === 'over') return false;
    this.phase = 'over';
    this.draw = true;
    return true;
  }

  /** Everyone passes their picked card to the left at the same time. */
  pass() {
    if (this.phase !== 'select' || !this.allPicked || this.isLastRound) return false;
    const n = this.players.length;
    const outgoing = this.players.map((p) => p.hand.find((c) => c.id === p.pick));
    this.players.forEach((p, i) => {
      const incoming = outgoing[(i - 1 + n) % n];
      const slot = p.hand.findIndex((c) => c.id === p.pick);
      p.hand[slot] = incoming;
      p.received = incoming.id;
      p.pick = null;
    });
    this.round++;
    return true;
  }

  eligible() { return this.players.filter((p) => canBoost(p.hand)); }

  declare(id) {
    if (this.phase === 'over') return { ok: false, reason: 'over' };
    const p = this.player(id);
    if (!p || !canBoost(p.hand)) return { ok: false, reason: 'not-eligible' };
    this.phase = 'over';
    this.winner = p;
    return { ok: true, player: p, matchingGroupId: p.hand[0].matchingGroupId };
  }
}
