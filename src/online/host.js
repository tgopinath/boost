// The room host. The host's browser is the referee: it keeps the lobby's seats, runs the
// BoostGame engine and the bots, deals each human their hand privately, and decides who
// called BOOST first. Everyone (the host included) plays through the same client view.

import { BoostGame } from '../engine/game.js';
import { botMove } from '../engine/bots.js';
import { Timers } from '../engine/timers.js';
import { getDifficulty, boostPoints, between } from '../engine/difficulty.js';
import {
  normalizeRules, roundsFor, onlineTimeoutMs, isTeams, isTournament, isSeries, seriesNeed, teamKey,
} from '../engine/rules.js';
import { decodePick } from '../engine/specials.js';
import { createSeries, createKnockout, nextMatch, recordMatch, recordSeries, simulateDuel } from '../engine/tournament.js';
import {
  MAX_SEATS, roomPath, playerPath, handPath, movePath, revealPath,
} from './rooms.js';

const BOT_NAMES = ['Rex', 'Mia', 'Juno', 'Ollie', 'Zara', 'Kiko', 'Bea', 'Taj', 'Nova', 'Pip'];
const HEARTBEAT_MS = 15000;

/** Points are kept per person for the life of the room: humans by uid, bots by name. */
export const scoreKey = (seat) => (seat.isBot ? `bot:${seat.name}` : seat.uid);

/** In 2v2, a seat's points belong to its team: seats 0+2 against 1+3. */
export function seatScoreKey(seats, i, teams) {
  if (!teams || seats.length !== 4) return scoreKey(seats[i]);
  return teamKey(scoreKey(seats[i % 2]), scoreKey(seats[(i % 2) + 2]));
}

export class RoomHost {
  constructor(store, code, { hostName, difficulty = 'medium', rules = {} }) {
    this.store = store;
    this.code = code;
    this.hostName = hostName;
    this.difficulty = getDifficulty(difficulty).id;
    this.rules = normalizeRules(rules);
    this.tournament = null;
    this.matchOver = false;
    this.scores = {};
    this.humans = [];       // joined players other than the host, in join order
    this.bots = [];         // bot names
    this.seats = [{ uid: store.uid, name: hostName, isBot: false }];
    this.inLobby = true;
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
    // Between games the room's `seats` still describe the last game; only the lobby list changes.
    this.patch(this.inLobby ? { seats, members: seats } : { members: seats });
    this.onSeats(seats);
  }

  setHostName(name) { this.hostName = name; this.syncSeats(); }
  setDifficulty(id) { this.difficulty = getDifficulty(id).id; this.patch({ difficulty: this.difficulty }); }
  setRules(r) { this.rules = normalizeRules(r); this.patch({ rules: this.rules }); }

  /** A fresh start from the lobby: a new tournament, and a new match when there is a target score. */
  resetTournament() {
    this.tournament = null;
    this.matchOver = false;
    if (this.rules.target) this.scores = {};
  }
  get level() { return getDifficulty(this.difficulty); }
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

  /**
   * makeDeck(seats, rules) → { deck, deckLabel }, where deck has handSize × seats cards.
   * In a knockout only the two players of the next match are dealt in; everyone else watches.
   */
  async startGame(makeDeck) {
    this.timers.clear();
    this.ended = true; // keep stale moves out while we deal
    this.syncSeats();  // pick up anyone who joined or left since the last game
    this.inLobby = false;
    const rules = this.rules;
    const level = this.level;
    if (this.matchOver) { this.scores = {}; this.matchOver = false; }
    let seats = this.seats.map((s) => ({ ...s }));
    if (seats.length < 2) throw new Error('You need at least 2 players.');

    let current = null;
    if (isTournament(rules) && (!this.tournament || this.tournament.champion)) {
      const entrants = seats.map((s) => ({ key: scoreKey(s), name: s.name, isBot: s.isBot }));
      this.tournament = isSeries(rules) ? createSeries(entrants, seriesNeed(rules)) : createKnockout(entrants);
    }
    if (this.tournament?.kind === 'knockout') {
      const t = this.tournament;
      const autoLines = [];
      for (;;) {
        const m = nextMatch(t);
        if (!m) break;
        const a = seats.find((s) => scoreKey(s) === m.a);
        const b = seats.find((s) => scoreKey(s) === m.b);
        if (a && b && !(a.isBot && b.isBot)) { current = m; seats = [a, b]; break; }
        // A player who left loses by walkover; two bots play instantly.
        let w = a && !b ? m.a : b && !a ? m.b : null;
        if (!w && a && b) {
          w = simulateDuel(m.a, m.b, {
            makeCards: () => makeDeck([a, b], rules).deck.cards,
            maxRounds: roundsFor(level, 2, rules), handSize: rules.handSize,
          });
        }
        if (!w) w = m.a;
        recordMatch(t, m.r, m.m, w);
        autoLines.push(`${t.entrants[w].name} beat ${t.entrants[w === m.a ? m.b : m.a].name}${a && b ? ' (bots)' : ' (walkover)'}`);
      }
      t.autoLines = autoLines;
      if (!current) {
        // Only bots were left: the bracket is finished without a game to deal.
        await this.patch({ status: 'over', tournament: t, current: null, winner: null, draw: false, passing: false });
        return;
      }
    }

    const teams = isTeams(rules, seats.length);
    const { deck, deckLabel } = makeDeck(seats, rules);
    this.gameId += 1;
    this.seatsInGame = seats;
    this.teams = teams;
    this.current = current;
    this.game = new BoostGame({
      players: seats.map((s, i) => ({ id: s.uid || `bot${i}`, name: s.name, isBot: s.isBot, uid: s.uid })),
      cards: deck.cards,
      maxRounds: roundsFor(level, seats.length, rules),
      handSize: rules.handSize,
      specials: rules.specials,
    });
    this.ended = false;
    this.passing = false;
    await Promise.all(this.game.players.filter((p) => !p.isBot).map((p) => this.writeHand(p)));
    await this.store.set(roomPath(this.code), {
      status: 'playing', seats, members: this.seats, gameId: this.gameId, round: this.game.round,
      ready: {}, passing: false, winner: null, draw: false, deckLabel, cardCount: deck.cards.length,
      difficulty: this.difficulty, maxRounds: this.game.maxRounds, scores: this.scores, heartbeat: Date.now(),
      rules, teams, tournament: this.tournament, current, matchWinner: null, events: [], ...this.publicState(),
    }, true);
    if (!this.movesUnsub) {
      this.movesUnsub = this.store.watchCol(`${roomPath(this.code)}/moves`, (rows) => this.onMoves(rows));
      this.unsubs.push(this.movesUnsub);
    }
    this.beginPhase();
  }

  /** Who holds a special card and who is frozen: public, so everyone can see it. */
  publicState() {
    const actions = {};
    const frozen = {};
    this.game.players.forEach((p, i) => {
      if (p.action) actions[i] = p.action;
      if (this.game.isFrozen(p)) frozen[i] = true;
    });
    return { actions, frozen };
  }

  writeHand(p) {
    return this.store.set(handPath(this.code, p.id), {
      gameId: this.gameId, round: this.game.round, cards: p.hand, received: this.game.round > 1 ? p.received : null,
      action: p.action || null, frozen: this.game.isFrozen(p),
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
      if (!p || p.isBot || p.pick || !r.data.pick) continue;
      const { cardId, action } = decodePick(r.data.pick);
      if (g.pick(p.id, cardId, !!action && action === p.action)) changed = true;
    }
    if (changed) { this.publishReady(); this.maybePass(); }
  }

  beginPhase() {
    const g = this.game;
    const level = this.level;
    g.players.forEach((p, i) => {
      if (p.isBot) {
        if (g.canBoostNow(p)) {
          this.timers.add(between(level.reaction), () => this.declare(p.id));
        } else {
          this.timers.add(between(level.think) + 100 + i * 220, () => {
            if (this.ended || p.pick) return;
            const move = botMove(p, g, Math.random, level.slip);
            g.pick(p.id, move.cardId, move.useAction);
            this.publishReady();
            this.maybePass();
          });
        }
      } else {
        const round = g.round;
        this.timers.add(onlineTimeoutMs(level, this.rules) + 1500, () => {
          if (this.ended || p.pick || g.round !== round || g.canBoostNow(p)) return;
          // Out of time: a random card goes for them, so a quiet phone can't freeze the table.
          g.pick(p.id, p.hand[Math.floor(Math.random() * p.hand.length)].id);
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
    if (g.isLastRound) return this.endInDraw();
    this.passing = true;
    this.publishReady(true);
    setTimeout(async () => {
      if (this.ended) return;
      this.timers.clear();
      g.pass();
      await Promise.all(g.players.filter((p) => !p.isBot).map((p) => this.writeHand(p)));
      this.passing = false;
      clearTimeout(this.publishTimer);
      const events = g.events.map((ev) => ({ type: ev.type, by: g.player(ev.by).seat, target: g.player(ev.target).seat }));
      await this.patch({ ready: {}, passing: false, round: g.round, events, ...this.publicState() });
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
    const gained = boostPoints(this.difficulty, this.game.round, this.game.maxRounds);
    const key = seatScoreKey(this.seatsInGame, p.seat, this.teams);
    this.scores = { ...this.scores, [key]: (this.scores[key] || 0) + gained };
    let matchWinner = null;
    if (this.rules.target && this.scores[key] >= this.rules.target) {
      this.matchOver = true;
      matchWinner = { key, seat: p.seat, team: this.teams ? p.seat % 2 : null, name: p.name, target: this.rules.target };
    }
    const t = this.tournament;
    if (t?.kind === 'series') recordSeries(t, scoreKey(this.seatsInGame[p.seat]));
    else if (t?.kind === 'knockout' && this.current) recordMatch(t, this.current.r, this.current.m, scoreKey(this.seatsInGame[p.seat]));
    this.publishEnd({
      draw: false,
      matchWinner,
      winner: {
        seat: p.seat, uid: p.uid || null, name: p.name, isBot: p.isBot, points: gained,
        title: p.hand[0].title, categoryLabel: p.hand[0].categoryLabel,
      },
    });
    return true;
  }

  endInDraw() {
    if (this.ended) return;
    this.ended = true;
    this.game.endInDraw();
    this.timers.clear();
    clearTimeout(this.publishTimer);
    if (this.tournament?.kind === 'series') recordSeries(this.tournament, null);
    // A drawn knockout match is simply replayed by the next startGame().
    this.publishEnd({ draw: true, winner: null, matchWinner: null });
  }

  publishEnd(result) {
    Promise.all(this.game.players.map((x, seat) =>
      this.store.set(revealPath(this.code, seat), { gameId: this.gameId, seat, uid: x.uid || null, name: x.name, isBot: x.isBot, cards: x.hand })))
      .finally(() => this.patch({ status: 'over', passing: false, scores: this.scores, tournament: this.tournament, ...result }));
  }

  /** Back to the lobby: everyone sees the seat list again. */
  toLobby() {
    this.timers.clear();
    this.ended = true;
    this.inLobby = true;
    this.syncSeats();
    return this.patch({ status: 'lobby', winner: null, seats: this.seats, members: this.seats });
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
