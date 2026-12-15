// Room data layout (Firestore, or the mock store):
//
//   boostRooms/{CODE}                public room doc, written by the host only
//     { code, hostUid, status: lobby|playing|over|closed,
//       seats:[{uid,name,isBot}]   the players in the current game (a knockout deals in two),
//       members:[{uid,name,isBot}] everyone in the room,
//       gameId, round, maxRounds, difficulty, ready:{seat:true}, passing, winner, draw,
//       scores:{uid, bot:Name or team:a+b → points}, deckLabel, cardCount, heartbeat,
//       rules (house rules), teams, tournament, current (knockout match), matchWinner,
//       actions:{seat:special}, frozen:{seat:true}, events:[{type,by,target}] }
//   boostRooms/{CODE}/players/{uid}  "I'm in this lobby", written by that player
//   boostRooms/{CODE}/hands/{uid}    that player's four cards, written by the host,
//                                    readable only by that player and the host
//   boostRooms/{CODE}/moves/{uid}    that player's pick / BOOST call, read by the host.
//                                    A special card rides in the pick: act:<swap|skip|freeze>:<cardId>
//   boostRooms/{CODE}/reveal/{seat}  every hand, published by the host when the game ends

import { shuffle } from '../util.js';
import { StoreError } from './store.js';

export const MAX_SEATS = 8;
export const CODE_LENGTH = 5;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1: easy to read aloud

export const roomPath = (code) => `boostRooms/${code}`;
export const playerPath = (code, uid) => `boostRooms/${code}/players/${uid}`;
export const handPath = (code, uid) => `boostRooms/${code}/hands/${uid}`;
export const movePath = (code, uid) => `boostRooms/${code}/moves/${uid}`;
export const revealPath = (code, seat) => `boostRooms/${code}/reveal/${seat}`;

export const normalizeCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
export const isValidCode = (s) => new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`).test(s);

function newCode() {
  const pool = shuffle([...ALPHABET]);
  return Array.from({ length: CODE_LENGTH }, () => pool[Math.floor(Math.random() * pool.length)]).join('');
}

export const joinLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

export async function createRoom(store, { hostName, difficulty }) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newCode();
    if (await store.get(roomPath(code))) continue; // taken, try another
    const now = Date.now();
    await store.create(roomPath(code), {
      code, hostUid: store.uid, status: 'lobby', createdAt: now, heartbeat: now,
      seats: [{ uid: store.uid, name: hostName, isBot: false }],
      gameId: 0, round: 0, ready: {}, passing: false, winner: null,
      deckLabel: '', cardCount: 0, difficulty, maxRounds: 0, scores: {},
    });
    await store.set(playerPath(code, store.uid), { name: hostName, joinedAt: now });
    return code;
  }
  throw new StoreError('exhausted', "Couldn't find a free room code. Try again.");
}

export async function joinRoom(store, code, name) {
  const room = await store.get(roomPath(code));
  if (!room || room.status === 'closed') throw new StoreError('not-found', `There's no open room ${code}. Check the code with the host.`);
  const list = room.members || room.seats;
  const seated = list.some((s) => s.uid === store.uid);
  // New players can join in the lobby or between games, not mid-game.
  if (!seated && room.status === 'playing') throw new StoreError('started', 'That game is in progress. Try again when this round ends.');
  if (!seated && list.length >= MAX_SEATS) throw new StoreError('full', 'That room is full (8 players).');
  await store.set(playerPath(code, store.uid), { name, joinedAt: Date.now() });
  return room;
}

export async function leaveRoom(store, code) {
  try { await store.del(playerPath(code, store.uid)); } catch { /* room may already be gone */ }
}
