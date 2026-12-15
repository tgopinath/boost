// The online room host, run against an in-memory store (no Firebase).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../src/cards/formats.js';
import '../src/cards/packs.js';
import { RoomHost, seatScoreKey, scoreKey } from '../src/online/host.js';
import { buildPool, generateDeck } from '../src/engine/deck.js';
import { encodePick } from '../src/engine/specials.js';

function memoryStore(uid = 'host-uid') {
  const docs = new Map();
  const watchers = new Set();
  const notify = (path) => {
    const col = path.slice(0, path.lastIndexOf('/'));
    for (const w of watchers) if (w.col === col) w.cb(rows(col));
  };
  const rows = (col) => [...docs.keys()].filter((k) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes('/'))
    .map((k) => ({ id: k.slice(col.length + 1), data: docs.get(k) }));
  return {
    uid, docs,
    get: async (p) => docs.get(p) ?? null,
    set: async (p, data, merge = false) => { docs.set(p, structuredClone(merge ? { ...(docs.get(p) || {}), ...data } : data)); notify(p); },
    create: async (p, data) => { docs.set(p, structuredClone(data)); },
    del: async (p) => { docs.delete(p); notify(p); },
    list: async (col) => rows(col),
    watchDoc: () => () => {},
    watchCol: (col, cb) => { const w = { col, cb }; watchers.add(w); cb(rows(col)); return () => watchers.delete(w); },
  };
}
const makeDeck = (seats, rules) => ({
  deck: generateDeck(buildPool(['animals', 'fruits'], {}), seats.length, Math.random, rules.handSize),
  deckLabel: 'Animals + Fruits',
});
const tick = () => new Promise((r) => setTimeout(r, 5));

test('team scores, 3-card hands and special cards in an online room', async () => {
  const store = memoryStore();
  const host = new RoomHost(store, 'ABCDE', { hostName: 'Gee', rules: { mode: 'teams', handSize: 3, specials: true, target: 50 } });
  host.watchLobby(() => {});
  host.addBot(); host.addBot(); host.addBot();
  await host.startGame(makeDeck);
  const room = store.docs.get('boostRooms/ABCDE');
  assert.equal(room.status, 'playing');
  assert.equal(room.teams, true);
  assert.equal(room.seats.length, 4);
  assert.equal(room.cardCount, 12);
  const myHand = store.docs.get('boostRooms/ABCDE/hands/host-uid');
  assert.equal(myHand.cards.length, 3);

  // A special card in the pick field is accepted only if you hold that card.
  const me = host.game.player('host-uid');
  me.action = 'skip';
  await store.set('boostRooms/ABCDE/moves/host-uid', { gameId: room.gameId, round: 1, pick: encodePick(null, 'skip'), boost: false, at: 1 });
  await tick();
  assert.equal(me.using, true);

  // Partner (seat 2, a bot) wins: the team scores.
  const partner = host.game.players[2];
  partner.hand = host.game.players.flatMap((p) => p.hand).filter((c, i, all) => all.filter((x) => x.matchingGroupId === c.matchingGroupId).length >= 3)
    .filter((c, _, all) => c.matchingGroupId === all[0].matchingGroupId).slice(0, 3);
  partner.frozen = 0;
  assert.ok(host.declare(partner.id));
  const key = seatScoreKey(host.seatsInGame, 0, true);
  assert.equal(key, seatScoreKey(host.seatsInGame, 2, true));
  assert.ok(host.scores[key] > 0);
  host.stop();
});

test('a knockout deals in two players and lets bots play each other instantly', async () => {
  const store = memoryStore();
  const host = new RoomHost(store, 'KNOCK', { hostName: 'Gee', rules: { mode: 'knockout' } });
  host.watchLobby(() => {});
  for (let i = 0; i < 4; i++) host.addBot();
  await host.startGame(makeDeck);
  const room = store.docs.get('boostRooms/KNOCK');
  assert.equal(room.members.length, 5);
  assert.equal(room.tournament.kind, 'knockout');
  if (room.status === 'playing') {
    assert.equal(room.seats.length, 2);
    assert.ok(room.seats.some((s) => s.uid === 'host-uid') || room.seats.every((s) => !s.isBot));
    assert.ok(room.current);
    const winner = host.game.players[0];
    winner.hand = Array.from({ length: 4 }, (_, i) => ({ id: `w${i}`, matchingGroupId: 'g' }));
    assert.ok(host.declare(winner.id));
    await tick(); await tick();
    const after = store.docs.get('boostRooms/KNOCK');
    assert.equal(after.status, 'over');
    const t = after.tournament;
    assert.equal(t.rounds[room.current.r].matches[room.current.m].winner, scoreKey(host.seatsInGame[0]));
  }
  host.stop();
});

test('the service worker caches every app file', () => {
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const walk = (dir) => fs.readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })
    .flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : [`${dir}/${d.name}`]));
  for (const f of walk('src').filter((f) => f.endsWith('.js'))) assert.ok(sw.includes(`'${f}'`), `${f} missing from sw.js`);
});
