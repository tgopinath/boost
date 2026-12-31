// Clubs, gifts and friends, in Firestore (shared gopinath-apps project, boost_* collections).
// The rules are in firebase/boost.rules; this file is the only code that writes these docs.
//
//   boost_clubCodes/{CODE}                 { club }                       join code → club id
//   boost_clubs/{club}                     { name, emblem, code, owner, members, lastIn, lastOut, createdAt }
//   boost_clubs/{club}/members/{uid}       { name, role: owner|admin|member, joinedAt, code, wk, pts, at, react }
//   boost_clubWeeks/{week}/clubs/{club}    { name, emblem, pts }         the weekly club ranking
//   boost_friends/{uid}/list/{other}       { name, room, at }            people you played online
//   boost_gifts/{from}_{to}_{day}          { from, to, fromName, day, kind, amount|item, via, club?, sentAt,
//                                            claimed, claimedAt?, thanks? }
//   boost_giftLog/{uid}                    { day, n, last }              gifts sent today (max 5)
//
// day = UTC days since 1970; week = Monday-based weeks since 1970 (both from the server clock).

import { firebase, currentUser } from './online/fb.js';
import { load, save } from './storage.js';
import { onAccountSwitch } from './account.js';
import { receiveGift } from './progress.js';

export const CLUB_MAX = 30;
export const GIFTS_PER_DAY = 5;
export const GIFT_EXPIRY_DAYS = 7;
export const GIFT_COINS = 25;
/** Starter cosmetics that can be gifted (the 50-coin items of the shop). */
export const GIFT_ITEMS = ['back-ember', 'back-lagoon', 'table-emerald', 'frame-silver'];
export const REACTIONS = ['👍', '🔥', '🎉', '👏', '😮', '💪', '🙌', '⭐'];
export const EMBLEMS = ['🦁', '🐯', '🦊', '🐼', '🦉', '🐬', '🐙', '🌵', '🚀', '⚡', '🔥', '🌙', '⭐', '🍀', '🎲', '🎯'];
/** Club points for a BOOST: against bots, and online. At most 40 per write (rules). */
export const CLUB_POINTS = { bot: 10, online: 20 };
const POINT_GAP_MS = 16000; // rules want 15 s between two point writes

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CLUB_CODE_LENGTH = 6;
export const dayNo = (ms = Date.now()) => Math.floor(ms / 86400000);
export const weekNo = (ms = Date.now()) => Math.floor((ms - 345600000) / 604800000);
export const normalizeClubCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CLUB_CODE_LENGTH);
export const isClubCode = (s) => new RegExp(`^[${CODE_ALPHABET}]{${CLUB_CODE_LENGTH}}$`).test(s);
export const validClubName = (s) => /^[A-Za-z0-9][A-Za-z0-9 ]{1,19}$/.test(String(s || ''));
export const cleanName = (s) => String(s || '').trim().slice(0, 16) || 'Player';

export class SocialError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** A friendly line for any error from here. */
export function socialMessage(e) {
  const code = e?.code || '';
  if (e instanceof SocialError) return e.message;
  if (code.includes('permission-denied')) return "That isn't allowed right now. Check your connection and try again.";
  if (code.includes('unavailable') || code.includes('network') || code.includes('failed-precondition')) return 'No connection. Check your internet and try again.';
  if (code.includes('operation-not-allowed') || code.includes('admin-restricted')) return 'Clubs are not switched on yet.';
  return e?.message || 'Something went wrong.';
}

async function ctx() {
  const h = await firebase();
  const u = await currentUser();
  return { ...h, uid: u.uid };
}
const d = (h, ...path) => h.F.doc(h.db, ...path);

/* ------------------------------------------------------------------ my club (kept on this device + in the account save) */

/** { id, code, name, emblem } of your club, or null. */
export const myClubRef = () => load('club', null);
function setMyClub(c) { save('club', c ? { id: c.id, code: c.code, name: c.name, emblem: c.emblem } : null); }

function newCode() {
  const b = new Uint8Array(CLUB_CODE_LENGTH);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join('');
}

/* ------------------------------------------------------------------ clubs */

/** Founds a club with you as owner. Returns { id, code, name, emblem }. */
export async function createClub({ name, emblem, myName }) {
  name = String(name || '').trim().replace(/\s+/g, ' ');
  if (!validClubName(name)) throw new SocialError('name', 'Club names use 2–20 letters, numbers and spaces.');
  if (!EMBLEMS.includes(emblem)) emblem = EMBLEMS[0];
  const h = await ctx();
  const { F } = h;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode();
    const ref = F.doc(F.collection(h.db, 'boost_clubs'));
    const b = F.writeBatch(h.db);
    b.set(ref, { name, emblem, code, owner: h.uid, members: 1, createdAt: F.serverTimestamp() });
    b.set(d(h, 'boost_clubCodes', code), { club: ref.id });
    b.set(d(h, 'boost_clubs', ref.id, 'members', h.uid), {
      name: cleanName(myName), role: 'owner', joinedAt: F.serverTimestamp(), code, wk: 0, pts: 0, at: F.serverTimestamp(), react: '',
    });
    try {
      await b.commit();
      const c = { id: ref.id, code, name, emblem };
      setMyClub(c);
      return c;
    } catch (e) {
      // A taken code makes the code doc an update, which the rules refuse: try another code.
      if (!String(e?.code).includes('permission-denied') || attempt === 4) throw e;
    }
  }
  throw new SocialError('exhausted', "Couldn't make a club code. Try again.");
}

/** Joins the club with this code. Returns { id, code, name, emblem }. */
export async function joinClub(code, myName) {
  code = normalizeClubCode(code);
  if (!isClubCode(code)) throw new SocialError('code', `Club codes have ${CLUB_CODE_LENGTH} letters and numbers.`);
  const h = await ctx();
  const { F } = h;
  const cs = await F.getDoc(d(h, 'boost_clubCodes', code));
  if (!cs.exists()) throw new SocialError('not-found', `There's no club with the code ${code}.`);
  const id = cs.data().club;
  const mine = myClubRef();
  if (mine && mine.id !== id) throw new SocialError('in-club', 'Leave your club first. You can be in one club at a time.');
  const meRef = d(h, 'boost_clubs', id, 'members', h.uid);
  const already = await F.getDoc(meRef).then((s) => s.exists(), () => false);
  if (!already) {
    const b = F.writeBatch(h.db);
    b.set(meRef, {
      name: cleanName(myName), role: 'member', joinedAt: F.serverTimestamp(), code, wk: 0, pts: 0, at: F.serverTimestamp(), react: '',
    });
    b.update(d(h, 'boost_clubs', id), { members: F.increment(1), lastIn: h.uid });
    try { await b.commit(); } catch (e) {
      if (String(e?.code).includes('permission-denied')) throw new SocialError('full', `That club is full (${CLUB_MAX} members).`);
      throw e;
    }
  }
  const club = (await F.getDoc(d(h, 'boost_clubs', id))).data();
  const c = { id, code, name: club.name, emblem: club.emblem };
  setMyClub(c);
  return c;
}

/** Watches your club and its members. cb({ club, members:[{uid,…}], me }) ; cb(null) if you're not in it. */
export async function watchClub(id, cb, onErr) {
  const h = await ctx();
  const { F } = h;
  let club = null;
  let members = null;
  const emit = () => {
    if (!club || !members) return;
    const me = members.find((m) => m.uid === h.uid) || null;
    cb({ club: { id, ...club }, members, me, uid: h.uid });
  };
  const lost = (e) => {
    if (String(e?.code).includes('permission-denied')) { setMyClub(null); cb(null); } else onErr?.(e);
  };
  const u1 = F.onSnapshot(d(h, 'boost_clubs', id), (s) => {
    if (!s.exists()) { setMyClub(null); cb(null); return; }
    club = s.data(); emit();
  }, lost);
  const u2 = F.onSnapshot(F.collection(h.db, 'boost_clubs', id, 'members'), (s) => {
    members = s.docs.map((x) => ({ uid: x.id, ...x.data() }));
    if (!members.some((m) => m.uid === h.uid)) { setMyClub(null); cb(null); return; }
    emit();
  }, lost);
  return () => { u1(); u2(); };
}

/** Points a member earned this week (0 when their last points were in an earlier week). */
export const weekPoints = (m, wk = weekNo()) => (m?.wk === wk ? m.pts || 0 : 0);
export const ROLE_ORDER = { owner: 0, admin: 1, member: 2 };
export const sortMembers = (list, wk = weekNo()) => [...list].sort((a, b) =>
  (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || (weekPoints(b, wk) - weekPoints(a, wk)) || a.name.localeCompare(b.name));

/** Leaves the club. The owner hands it over first, or closes it when nobody else is left. */
export async function leaveClub(id) {
  const h = await ctx();
  const { F } = h;
  const me = await F.getDoc(d(h, 'boost_clubs', id, 'members', h.uid));
  if (!me.exists()) { setMyClub(null); return; }
  if (me.data().role === 'owner') {
    const club = (await F.getDoc(d(h, 'boost_clubs', id))).data();
    if (club.members > 1) throw new SocialError('owner', 'Hand the club to another member before you leave.');
    const b = F.writeBatch(h.db);
    b.delete(d(h, 'boost_clubs', id, 'members', h.uid));
    b.delete(d(h, 'boost_clubCodes', club.code));
    b.delete(d(h, 'boost_clubs', id));
    await b.commit();
  } else {
    const b = F.writeBatch(h.db);
    b.delete(d(h, 'boost_clubs', id, 'members', h.uid));
    b.update(d(h, 'boost_clubs', id), { members: F.increment(-1), lastOut: h.uid });
    await b.commit();
  }
  setMyClub(null);
}

/** Owner: removes anyone. Admin: removes members. */
export async function removeMember(id, uid) {
  const h = await ctx();
  const { F } = h;
  const b = F.writeBatch(h.db);
  b.delete(d(h, 'boost_clubs', id, 'members', uid));
  b.update(d(h, 'boost_clubs', id), { members: F.increment(-1), lastOut: uid });
  await b.commit();
}

/** Owner: makes a member an admin ('admin') or back ('member'). */
export async function setRole(id, uid, role) {
  const h = await ctx();
  await h.F.updateDoc(d(h, 'boost_clubs', id, 'members', uid), { role });
}

/** Owner: hands the club to another member. You become an admin. */
export async function transferClub(id, uid) {
  const h = await ctx();
  const { F } = h;
  const b = F.writeBatch(h.db);
  b.update(d(h, 'boost_clubs', id), { owner: uid });
  b.update(d(h, 'boost_clubs', id, 'members', uid), { role: 'owner' });
  b.update(d(h, 'boost_clubs', id, 'members', h.uid), { role: 'admin' });
  await b.commit();
}

/** Your reaction next to your name in the club (one of REACTIONS, or '' to clear). */
export async function setReaction(id, emoji) {
  if (emoji && !REACTIONS.includes(emoji)) throw new SocialError('react', 'Pick one of the reactions.');
  const h = await ctx();
  await h.F.updateDoc(d(h, 'boost_clubs', id, 'members', h.uid), { react: emoji || '' });
}

/** Adds weekly points for you and your club (same batch, so the ranking always adds up). */
export async function addClubPoints(id, pts) {
  pts = Math.max(1, Math.min(40, Math.floor(pts)));
  const h = await ctx();
  const { F } = h;
  const wk = weekNo();
  const meRef = d(h, 'boost_clubs', id, 'members', h.uid);
  const boardRef = d(h, 'boost_clubWeeks', String(wk), 'clubs', id);
  await F.runTransaction(h.db, async (tx) => {
    const me = await tx.get(meRef);
    const club = await tx.get(d(h, 'boost_clubs', id));
    if (!me.exists() || !club.exists()) throw new SocialError('not-member', "You're not in this club any more.");
    const m = me.data();
    const before = m.wk === wk ? m.pts || 0 : 0;
    tx.update(meRef, { wk, pts: before + pts, at: F.serverTimestamp() });
    tx.set(boardRef, { name: club.data().name, emblem: club.data().emblem, pts: F.increment(pts) }, { merge: true });
  });
}

/* Wins become club points. They wait on this device and go out one batch at a time,
   15 s apart (rules), so a quick run of wins or a dropped connection never loses any. */
let flushing = false;
let lastFlush = 0;
export function queueClubPoints(pts) {
  if (!myClubRef()) return;
  save('clubPending', (load('clubPending', 0) || 0) + pts);
  flushClubPoints();
}
export async function flushClubPoints() {
  if (flushing) return;
  const club = myClubRef();
  let pending = load('clubPending', 0) || 0;
  if (!club || pending <= 0) return;
  flushing = true;
  try {
    while (pending > 0 && myClubRef()?.id === club.id) {
      const wait = lastFlush + POINT_GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const n = Math.min(40, pending);
      try {
        await addClubPoints(club.id, n);
      } catch (e) {
        if (e instanceof SocialError) { save('clubPending', 0); return; }
        lastFlush = Date.now();
        if (String(e?.code).includes('permission-denied')) continue; // too soon after joining: wait and retry
        return; // offline: try again after the next win
      }
      lastFlush = Date.now();
      pending = (load('clubPending', 0) || 0) - n;
      save('clubPending', Math.max(0, pending));
    }
  } finally { flushing = false; }
}

/** This week's club ranking: [{ id, name, emblem, pts, rank }]. */
export async function clubRanking(limit = 50, wk = weekNo()) {
  const h = await ctx();
  const { F } = h;
  const q = F.query(F.collection(h.db, 'boost_clubWeeks', String(wk), 'clubs'), F.orderBy('pts', 'desc'), F.limit(limit));
  const s = await F.getDocs(q);
  return s.docs.map((x, i) => ({ id: x.id, ...x.data(), rank: i + 1 }));
}

/* ------------------------------------------------------------------ friends (people you played online) */

/** Remembers the other humans at an online table. Called when a game ends (the room still exists). */
export async function recordFriends(room, people) {
  const h = await ctx();
  const { F } = h;
  await Promise.all(people.filter((p) => p.uid && p.uid !== h.uid && !p.isBot).map((p) =>
    F.setDoc(d(h, 'boost_friends', h.uid, 'list', p.uid), { name: cleanName(p.name), room, at: F.serverTimestamp() })
      .catch(() => {})));
}

/** [{ uid, name, at }] most recent first. */
export async function listFriends() {
  const h = await ctx();
  const { F } = h;
  const s = await F.getDocs(F.collection(h.db, 'boost_friends', h.uid, 'list'));
  return s.docs.map((x) => ({ uid: x.id, ...x.data() }))
    .sort((a, b) => (b.at?.toMillis?.() || 0) - (a.at?.toMillis?.() || 0));
}

/* ------------------------------------------------------------------ gifts */

export const giftId = (from, to, day) => `${from}_${to}_${day}`;

/** What you sent today: { count, to: Set of uids, left }. */
export async function giftsSentToday() {
  const h = await ctx();
  const { F } = h;
  const day = dayNo();
  const log = await F.getDoc(d(h, 'boost_giftLog', h.uid)).catch(() => null);
  const s = await F.getDocs(F.query(F.collection(h.db, 'boost_gifts'), F.where('from', '==', h.uid), F.where('day', '==', day)));
  const to = new Set(s.docs.map((x) => x.data().to));
  const count = Math.max(to.size, log?.exists() && log.data().day === day ? log.data().n : 0);
  return { count, to, left: Math.max(0, GIFTS_PER_DAY - count) };
}

/**
 * Sends today's free gift to a club-mate (via 'club', club id) or a friend you played (via 'friend').
 * gift: { kind: 'coins' } or { kind: 'item', item }. Nothing is taken from your own wallet.
 */
export async function sendGift({ to, via, club, gift, myName }) {
  const h = await ctx();
  const { F } = h;
  if (!to || to === h.uid) throw new SocialError('to', 'Pick someone to send a gift to.');
  const content = gift?.kind === 'item' && GIFT_ITEMS.includes(gift.item) ? { kind: 'item', item: gift.item } : { kind: 'coins', amount: GIFT_COINS };
  const tryDay = async (day) => {
    const id = giftId(h.uid, to, day);
    await F.runTransaction(h.db, async (tx) => {
      const logRef = d(h, 'boost_giftLog', h.uid);
      const log = await tx.get(logRef);
      const n = (log.exists() && log.data().day === day ? log.data().n : 0) + 1;
      if (n > GIFTS_PER_DAY) throw new SocialError('limit', `You've sent all ${GIFTS_PER_DAY} gifts for today. More tomorrow!`);
      tx.set(d(h, 'boost_gifts', id), {
        from: h.uid, to, fromName: cleanName(myName), day, ...content,
        via: via === 'club' ? 'club' : 'friend', ...(via === 'club' ? { club } : {}),
        sentAt: F.serverTimestamp(), claimed: false,
      });
      tx.set(logRef, { day, n, last: id });
    });
    return id;
  };
  const today = dayNo();
  try { return await tryDay(today); } catch (e) {
    if (e instanceof SocialError) throw e;
    if (String(e?.code).includes('permission-denied')) {
      // The gift doc already exists (you can read your own gifts): one per person per day.
      const sent = await F.getDoc(d(h, 'boost_gifts', giftId(h.uid, to, today))).then((x) => x.exists(), () => false);
      if (sent) throw new SocialError('sent', 'You already sent them a gift today.');
      // Near midnight this device's clock and the server's may disagree on the day.
      const other = new Date().getUTCHours() >= 12 ? today + 1 : today - 1;
      try { return await tryDay(other); } catch (e2) {
        if (e2 instanceof SocialError) throw e2;
        throw new SocialError('denied', via === 'club'
          ? "That gift couldn't be sent. Are you both still in the club?"
          : "That gift couldn't be sent. Gifts go to friends who played you online.");
      }
    }
    throw e;
  }
}

/** Unclaimed gifts for you from the last 7 days, newest first. */
export async function giftInbox() {
  const h = await ctx();
  const { F } = h;
  const s = await F.getDocs(F.query(F.collection(h.db, 'boost_gifts'), F.where('to', '==', h.uid), F.where('claimed', '==', false)));
  const oldest = dayNo() - GIFT_EXPIRY_DAYS;
  return s.docs.map((x) => ({ id: x.id, ...x.data() }))
    .filter((g) => g.day >= oldest)
    .sort((a, b) => b.day - a.day || (b.sentAt?.toMillis?.() || 0) - (a.sentAt?.toMillis?.() || 0));
}

/** Claims a gift (once; only you) and pays it into your wallet. thanks: an optional reaction. */
export async function claimGift(g, thanks = '') {
  const h = await ctx();
  const { F } = h;
  const patch = { claimed: true, claimedAt: F.serverTimestamp() };
  if (thanks && REACTIONS.includes(thanks)) patch.thanks = thanks;
  await F.updateDoc(d(h, 'boost_gifts', g.id), patch);
  return receiveGift(g.id, g);
}

/** Thank-you reactions on gifts you sent recently: [{ to, thanks, item|amount }]. */
export async function giftThanks() {
  const h = await ctx();
  const { F } = h;
  const s = await F.getDocs(F.query(F.collection(h.db, 'boost_gifts'), F.where('from', '==', h.uid), F.where('claimed', '==', true)));
  return s.docs.map((x) => ({ id: x.id, ...x.data() })).filter((g) => g.thanks && g.day >= dayNo() - GIFT_EXPIRY_DAYS);
}

/* ------------------------------------------------------------------ account switch */

// When "Sign in with Google" switches to an account that already existed, the guest's club seat
// would be left behind. Leave as the guest (freeing the seat), then join again as the account.
// A guest who founded a club alone takes it along (closed and founded again, same name and emblem);
// one who owns a club with other members keeps it under the guest id (hand it over first to move).
let carry = null;
onAccountSwitch({
  async before() {
    carry = null;
    const c = myClubRef();
    if (!c) return;
    const h = await ctx();
    const me = await h.F.getDoc(d(h, 'boost_clubs', c.id, 'members', h.uid)).catch(() => null);
    setMyClub(null);
    if (!me?.exists()) return;
    const club = (await h.F.getDoc(d(h, 'boost_clubs', c.id)).catch(() => null))?.data();
    if (me.data().role === 'owner' && club && club.members > 1) return;
    await leaveClub(c.id);
    carry = me.data().role === 'owner' ? { refound: true, name: club?.name || c.name, emblem: club?.emblem || c.emblem, myName: me.data().name }
      : { code: c.code, myName: me.data().name };
  },
  async after() {
    const c = carry;
    carry = null;
    if (!c || myClubRef()) return; // the account's own club (from its save) wins
    if (c.refound) await createClub({ name: c.name, emblem: c.emblem, myName: c.myName }).catch(() => {});
    else await joinClub(c.code, c.myName).catch(() => {});
  },
});
