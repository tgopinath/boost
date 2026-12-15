// The BOOST rules engine. It knows nothing about what a card shows: it only reads
// card.id and card.matchingGroupId, so any content format works without changes here.

import { shuffle } from '../util.js';
import { SPECIAL_IDS } from './specials.js';

export const HAND_SIZE = 4;
/** A Skip pick: the player keeps their whole hand this pass. */
export const SKIP_PICK = '__skip';

/** All cards from one group. size defaults to the hand's own length (3, 4 or 5). */
export function canBoost(hand, size = hand?.length) {
  return Array.isArray(hand) && size >= 3 && hand.length === size &&
    hand.every((c) => c.matchingGroupId === hand[0].matchingGroupId);
}

export function groupCounts(hand) {
  const m = new Map();
  for (const c of hand) m.set(c.matchingGroupId, (m.get(c.matchingGroupId) || 0) + 1);
  return m;
}

export const bestSet = (hand) => Math.max(0, ...groupCounts(hand).values());

export class BoostGame {
  /**
   * maxRounds: the game is a draw if nobody has called BOOST by the end of that round (0 = no limit).
   * handSize: cards per hand (and per group). specials: deal Swap / Skip / Freeze cards.
   */
  constructor({ players, cards, rng = Math.random, maxRounds = 0, handSize = HAND_SIZE, specials = false }) {
    if (cards.length !== players.length * handSize) {
      throw new Error(`Deck needs ${players.length * handSize} cards, got ${cards.length}`);
    }
    this.rng = rng;
    this.handSize = handSize;
    this.specials = !!specials;
    this.players = players.map((p, seat) => ({
      ...p, seat, hand: [], pick: null, received: null, target: null, action: null, using: false, frozen: 0,
    }));
    this.round = 1;
    this.phase = 'select';
    this.winner = null;
    this.draw = false;
    this.maxRounds = maxRounds;
    this.events = []; // what the special cards did in the last pass
    this.deal(cards);
    if (this.specials) this.dealSpecials();
  }

  /** Random deal. Re-deals so nobody starts with BOOST already. */
  deal(cards) {
    const h = this.handSize;
    for (let attempt = 0; attempt < 200; attempt++) {
      const s = shuffle(cards, this.rng);
      this.players.forEach((p, i) => { p.hand = s.slice(i * h, (i + 1) * h); });
      if (!this.players.some((p) => canBoost(p.hand, h))) return;
    }
  }

  /** About half the table starts with a special card in their action slot. */
  dealSpecials() {
    const n = this.players.length;
    const who = shuffle(this.players, this.rng).slice(0, Math.ceil(n / 2));
    const kinds = shuffle(SPECIAL_IDS, this.rng);
    who.forEach((p, i) => { p.action = kinds[i % kinds.length]; });
  }

  player(id) { return this.players.find((p) => p.id === id); }
  nextOf(id) { const p = this.player(id); return this.players[(p.seat + 1) % this.players.length]; }
  prevOf(id) { const n = this.players.length; const p = this.player(id); return this.players[(p.seat - 1 + n) % n]; }

  isFrozen(p) { return !!p && p.frozen === this.round; }
  canBoostNow(p) { return !!p && canBoost(p.hand, this.handSize) && !this.isFrozen(p); }

  /** useAction: play the special card in your slot along with this pick. */
  pick(id, cardId, useAction = false) {
    if (this.phase !== 'select') return false;
    const p = this.player(id);
    if (!p) return false;
    const using = !!(useAction && p.action && !this.isLastRound);
    if (using && p.action === 'skip') {
      p.pick = SKIP_PICK;
      p.using = true;
      return true;
    }
    if (!p.hand.some((c) => c.id === cardId)) return false;
    p.pick = cardId;
    p.using = using;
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

  /**
   * Everyone passes their picked card to the left at the same time. Players who use
   * Skip or Swap sit out, and cards pass around them. Then swaps and freezes apply.
   */
  pass() {
    if (this.phase !== 'select' || !this.allPicked || this.isLastRound) return false;
    const n = this.players.length;
    const sitsOut = (p) => p.using && (p.action === 'skip' || p.action === 'swap');
    const ring = this.players.filter((p) => !sitsOut(p));
    const outgoing = ring.map((p) => p.hand.find((c) => c.id === p.pick));
    this.players.forEach((p) => { p.received = null; });
    ring.forEach((p, k) => {
      if (ring.length < 2) return;
      const incoming = outgoing[(k - 1 + ring.length) % ring.length];
      const slot = p.hand.findIndex((c) => c.id === p.pick);
      p.hand[slot] = incoming;
      p.received = incoming.id;
    });

    // Special cards, in seat order.
    this.events = [];
    const used = [];
    for (const p of this.players) {
      if (!p.using || !p.action) continue;
      const target = this.players[(p.seat + 1) % n];
      if (p.action === 'swap') {
        const mine = p.hand.findIndex((c) => c.id === p.pick);
        const theirs = Math.floor(this.rng() * target.hand.length);
        if (mine >= 0) {
          const give = p.hand[mine];
          const take = target.hand[theirs];
          p.hand[mine] = take;
          target.hand[theirs] = give;
          p.received = take.id;
          target.received = give.id;
        }
      } else if (p.action === 'freeze') {
        target.frozen = this.round + 1;
      }
      this.events.push({ type: p.action, by: p.id, target: target.id });
      used.push({ seat: p.seat, action: p.action });
      p.action = null;
    }
    // A used card travels left to the next empty slot.
    for (const u of used) {
      for (let k = 1; k < n; k++) {
        const q = this.players[(u.seat + k) % n];
        if (!q.action) { q.action = u.action; break; }
      }
    }

    this.players.forEach((p) => { p.pick = null; p.using = false; });
    this.round++;
    return true;
  }

  eligible() { return this.players.filter((p) => this.canBoostNow(p)); }

  declare(id) {
    if (this.phase === 'over') return { ok: false, reason: 'over' };
    const p = this.player(id);
    if (!p || !canBoost(p.hand, this.handSize)) return { ok: false, reason: 'not-eligible' };
    if (this.isFrozen(p)) return { ok: false, reason: 'frozen' };
    this.phase = 'over';
    this.winner = p;
    return { ok: true, player: p, matchingGroupId: p.hand[0].matchingGroupId };
  }
}
