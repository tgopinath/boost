// The room host. The host's browser is the referee: it keeps the lobby's seats, runs the
// BoostGame engine and the bots, deals each human their hand privately, and decides who
// called BOOST first. Everyone (the host included) plays through the same client view.

import { BoostGame, canBoost } from '../engine/game.js';
import { botPick, REACTION } from '../engine/bots.js';
import { Timers } from '../engine/timers.js';
import {
  MAX_SEATS, roomPath, playerPath, handPath, movePath, revealPath,
} from './rooms.js';

const BOT_NAMES = ['Rex', 'Mia', 'Juno', 'Ollie', 'Zara', 'Kiko', 'Bea', 'Taj', 'Nova', 'Pip'];
const HUMAN_TURN_MS = 45000; // a human who doesn't pick in time gets a pick made for them
const HEARTBEAT_MS = 15000;

export class RoomHost {
  constructor(store, code, { hostName, speed = 'normal' }) {
    this.store = store;
    this.code = code;
    this.hostName = hostName;
    this.speed = speed;
    this.humans = [];       // joined players other than the host, in join order
    this.bots = [];         // bot names
    this.seats = [{ uid: store.uid, name: hostName, isBot: false }];
    this.gameId = 0;
    this.game = null;
    this.timers = new Timers();
    this.unsubs = [];
    this.onSeats = () => {};
    this.publishTimer = null;
    this.beat = setInterval(() => this.patch({ heartbeat: Date.now() }), HEARTBEAT_MS);
  }

  patch(data) {
    return this.store.set(roomPath(this.code), data, true).catch((e) => console.warn('[boost] room update failed', e));
  }

  /* ---------------------------------------------------------------- lobby */

  watchLobby(onSeats) {
    this.onSeats = onSeats;
    this.unsubs.push(this.store.watchCol(`${roomPath(this.code)}/players`, (rows) => {
      this.humans = rows
        .filter((r) => r.id !== this.store.uid && r.data?.name)
        .sort((a, b) => (a.data.joinedAt || 0) - (b.data.joinedAt || 0))
        .map((r) => ({ uid: r.id, name: String(r.data.name).slice(0, 16) }));
      if (!this.inGame()) this.syncSeats(); // seats are fixed while a game runs
    }));
    this.syncSeats();
  }

  syncSeats() {
    const used = new Set();
    const unique = (name) => {
      let n = name.trim() || 'Player';
      for (let i = 2; used.has(n.toLowerCase()); i++) n = `${name.trim()} ${i}`;
      used.add(n.toLowerCase());
      return n;
    };
    const seats = [{ uid: this.store.uid, name: unique(this.hostName), isBot: false }];
    for (const h of this.humans) if (seats.length < MAX_SEATS) seats.push({ uid: h.uid, name: unique(h.name), isBot: false });
    for (const b of this.bots) if (seats.length < MAX_SEATS) seats.push({ uid: null, name: unique(b), isBot: true });
    this.seats = seats;
    this.patch({ seats });
    this.onSeats(seats);
  }

  setHostName(name) { this.hostName = name; this.syncSeats(); }
  setSpeed(speed) { this.speed = speed; }
  canAddBot() { return this.seats.length < MAX_SEATS; }

  addBot() {
    if (!this.canAddBot()) return;
    const used = new Set(this.seats.map((s) => s.name.toLowerCase()));
    this.bots.push(BOT_NAMES.find((b) => !used.has(b.toLowerCase())) || `Bot ${this.bots.length + 1}`);
    this.syncSeats();
  }

  removeSeat(index) {
    const s = this.seats[index];
    if (!s || index === 0) return;
    if (s.isBot) {
      // Bot seats appear in the same order as this.bots.
      const botIndex = this.seats.slice(0, index + 1).filter((x) => x.isBot).length - 1;
      this.bots.splice(botIndex, 1);
    } else {
      this.store.del(playerPath(this.code, s.uid)).catch(() => {});
      this.humans = this.humans.filter((h) => h.uid !== s.uid);
    }
    this.syncSeats();
  }

  /* ---------------------------------------------------------------- game */

  inGame() { return !!this.game && !this.game.winner && !this.ended; }

  /** makeDeck(seats) → { deck, deckLabel }, where deck has exactly 4 × seats cards. */
  async startGame(makeDeck) {
    this.timers.clear();
    this.ended = true; // keep stale moves out while we deal
    this.syncSeats();  // pick up anyone who joined or left since the last game
    const seats = this.seats.map((s) => ({ ...s }));
    if (seats.length < 2) throw new Error('You need at least 2 players.');
    const { deck, deckLabel } = makeDeck(seats);
    this.gameId += 1;
    this.seatsInGame = seats;
    this.game = new BoostGame({
      players: seats.map((s, i) => ({ id: s.uid || `bot${i}`, name: s.name, isBot: s.isBot, uid: s.uid })),
      cards: deck.cards,
    });
    this.ended = false;
    this.passing = false;
    await Promise.all(this.game.players.filter((p) => !p.isBot).map((p) => this.writeHand(p)));
    await this.store.set(roomPath(this.code), {
      status: 'playing', seats, gameId: this.gameId, round: this.game.round,
      ready: {}, passing: false, winner: null, deckLabel, cardCount: deck.cards.length,
      speed: this.speed, heartbeat: Date.now(),
    }, true);
    if (!this.movesUnsub) {
      this.movesUnsub = this.store.watchCol(`${roomPath(this.code)}/moves`, (rows) => this.onMoves(rows));
      this.unsubs.push(this.movesUnsub);
    }
    this.beginPhase();
  }

  writeHand(p) {
    return this.store.set(handPath(this.code, p.id), {
      gameId: this.gameId, round: this.game.round, cards: p.hand, received: this.game.round > 1 ? p.received : null,
    });
  }

  onMoves(rows) {
    const g = this.game;
    if (!g || this.ended) return;
    // BOOST calls first, earliest first: the first valid one wins.
    const live = rows.filter((r) => r.data?.gameId === this.gameId && r.data.round === g.round);
    for (const r of live.filter((x) => x.data.boost).sort((a, b) => (a.data.at || 0) - (b.data.at || 0))) {
      if (this.declare(r.id)) return;
    }
    let changed = false;
    for (const r of live) {
      const p = g.player(r.id);
      if (p && !p.isBot && !p.pick && r.data.pick && g.pick(p.id, r.data.pick)) changed = true;
    }
    if (changed) { this.publishReady(); this.maybePass(); }
  }

  beginPhase() {
    const g = this.game;
    g.players.forEach((p, i) => {
      if (p.isBot) {
        if (canBoost(p.hand)) {
          const [a, b] = REACTION[this.speed] || REACTION.normal;
          this.timers.add(a + Math.random() * (b - a), () => this.declare(p.id));
        } else {
          this.timers.add(600 + i * 240 + Math.random() * 700, () => {
            if (this.ended || p.pick) return;
            g.pick(p.id, botPick(p, Math.random, this.speed, g.round));
            this.publishReady();
            this.maybePass();
          });
        }
      } else {
        const round = g.round;
        this.timers.add(HUMAN_TURN_MS, () => {
          if (this.ended || p.pick || g.round !== round || canBoost(p.hand)) return;
          g.pick(p.id, botPick(p, Math.random, 'normal', g.round)); // they went quiet; keep the table moving
          this.publishReady();
          this.maybePass();
        });
      }
    });
  }

  /** Ready flags change in bursts (bots pick together), so batch them. */
  publishReady(now = false) {
    clearTimeout(this.publishTimer);
    const send = () => {
      const ready = {};
      this.game.players.forEach((p, i) => { if (p.pick) ready[i] = true; });
      this.patch({ ready, passing: this.passing, round: this.game.round });
    };
    if (now) send(); else this.publishTimer = setTimeout(send, 120);
  }

  maybePass() {
    const g = this.game;
    if (this.passing || this.ended || !g.allPicked) return;
    this.passing = true;
    this.publishReady(true);
    setTimeout(async () => {
      if (this.ended) return;
      this.timers.clear();
      g.pass();
      await Promise.all(g.players.filter((p) => !p.isBot).map((p) => this.writeHand(p)));
      this.passing = false;
      clearTimeout(this.publishTimer);
      await this.patch({ ready: {}, passing: false, round: g.round });
      this.beginPhase();
    }, 650);
  }

  declare(id) {
    if (this.ended) return false;
    const r = this.game.declare(id);
    if (!r.ok) return false;
    this.ended = true;
    this.timers.clear();
    clearTimeout(this.publishTimer);
    const p = r.player;
    Promise.all(this.game.players.map((x, seat) =>
      this.store.set(revealPath(this.code, seat), { gameId: this.gameId, seat, uid: x.uid || null, name: x.name, isBot: x.isBot, cards: x.hand })))
      .finally(() => this.patch({
        status: 'over', passing: false,
        winner: { seat: p.seat, uid: p.uid || null, name: p.name, isBot: p.isBot, title: p.hand[0].title, categoryLabel: p.hand[0].categoryLabel },
      }));
    return true;
  }

  /** Ends the room for everyone and removes what the host can remove. */
  async close() {
    if (this.closed) return;
    this.closed = true;
    this.stop();
    const base = roomPath(this.code);
    await this.patch({ status: 'closed' });
    for (const col of ['hands', 'moves', 'reveal', 'players']) {
      try {
        const rows = await this.store.list(`${base}/${col}`);
        await Promise.all(rows.map((r) => this.store.del(`${base}/${col}/${r.id}`)));
      } catch { /* best effort */ }
    }
    try { await this.store.del(base); } catch { /* best effort */ }
  }

  stop() {
    this.timers.clear();
    clearInterval(this.beat);
    clearTimeout(this.publishTimer);
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.movesUnsub = null;
  }
}

export { movePath };
