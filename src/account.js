// Guest or account. BOOST signs every player in: as a guest (Firebase anonymous sign-in) or with
// Google through the shared Baniantree account (Firebase project gopinath-apps, the same one
// games.baniantreee.com, 2048 Universe and the other games use).
//
// • Continue as guest: progress stays on this device and is also kept under the guest id, so
//   clubs, gifts and friends work right away.
// • Sign in with Google: the guest is *linked* to the Google account, so the id stays the same and
//   nothing is lost (club seat, gifts, friends, progress). If that Google account already plays
//   BOOST elsewhere, we switch to it and merge this device's progress into it (by max, like the
//   games site does), and carry the club over.
// • Progress syncs to bt_players/{uid}.games.boost.save: the same slot the games site fills when
//   BOOST runs there through the Baniantree SDK, so it follows the player everywhere.
//
// Web: Google popup. Android/iOS apps (Capacitor): the native Google picker through the
// @capacitor-firebase/authentication plugin, whose token is handed to the web SDK.

import { firebase, currentUser } from './online/fb.js';
import { load, save } from './storage.js';
import { onProgress } from './progress.js';
import { btSaveBlob, btMergeBlob } from './baniantree.js';

export const ACCOUNT_COLLECTION = 'bt_players';
export const SLUG = 'boost';

const BLANK = { ready: false, uid: null, guest: true, name: null, photo: null, email: null, syncing: false, syncedAt: null, error: null };
let state = { ...BLANK };
const listeners = new Set();
function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => { try { fn(state); } catch { /* listener errors stay local */ } });
}
export const getAccount = () => state;
export function onAccount(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** 'guest' | 'google' once the player has picked on the sign-in screen, else null. */
export const loginChoice = () => load('login', null);
export const setLoginChoice = (v) => save('login', v);

const google = (u) => u.providerData?.find((p) => p.providerId === 'google.com') || {};
const nameOf = (u) => (u.isAnonymous ? null : u.displayName || google(u).displayName || null);
const fromUser = (u) => ({
  uid: u.uid, guest: !!u.isAnonymous, name: nameOf(u),
  photo: u.photoURL || google(u).photoURL || null, email: u.email || google(u).email || null,
});

/* ------------------------------------------------------------------ sync */

let lastPushed = '';
let syncTimer = null;
let started = false;
const int = (n) => (Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0);

/**
 * Pulls the account copy, merges it into this device (nothing earned is lost) and writes the
 * merged copy back. The account doc keeps every other game's data: the shared rules want the
 * whole profile on each write.
 */
export async function syncNow() {
  const { db, auth, F } = await firebase();
  const u = auth.currentUser;
  if (!u) return false;
  set({ syncing: true, error: null });
  try {
    let pushed = '';
    await F.runTransaction(db, async (tx) => {
      const ref = F.doc(db, ACCOUNT_COLLECTION, u.uid);
      const snap = await tx.get(ref);
      const d = snap.exists() ? snap.data() : {};
      const mine = (d.games && d.games[SLUG]) || {};
      if (typeof mine.save === 'string') {
        try {
          const blob = JSON.parse(mine.save);
          btMergeBlob(blob);
          if (blob.club?.id && !load('club', null)) save('club', blob.club);
        } catch { /* a bad blob is ignored */ }
      }
      const blob = { ...btSaveBlob(), club: load('club', null) };
      pushed = JSON.stringify(blob);
      const game = {
        ...mine,
        save: pushed,
        best: Math.max(Number(mine.best) || 0, blob.points || 0),
        plays: Math.max(Number(mine.plays) || 0, blob.games || 0),
        updatedAt: Date.now(),
      };
      tx.set(ref, {
        xp: int(d.xp), coins: int(d.coins),
        got: Array.isArray(d.got) ? d.got.slice(0, 200) : [],
        seen: Array.isArray(d.seen) ? d.seen.slice(0, 200) : [],
        games: { ...(d.games || {}), [SLUG]: game },
        name: nameOf(u) ? nameOf(u).slice(0, 100) : (typeof d.name === 'string' ? d.name : null),
        updatedAt: F.serverTimestamp(),
      });
    });
    lastPushed = pushed;
    set({ syncing: false, syncedAt: Date.now() });
    return true;
  } catch (e) {
    set({ syncing: false, error: 'Progress could not be saved to your account yet. It will try again after your next game.' });
    return false;
  }
}

function scheduleSync() {
  if (!state.uid) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const blob = JSON.stringify({ ...btSaveBlob(), club: load('club', null) });
    if (blob !== lastPushed) syncNow();
  }, 2500);
}

/**
 * Signs in (as a guest when nobody is signed in yet), keeps the state up to date and syncs
 * progress. Safe to call more than once. Resolves with the account state, or null offline.
 */
export async function startAccount() {
  try {
    const { auth, A } = await firebase();
    const u = await currentUser();
    set({ ...fromUser(u), ready: true });
    if (!started) {
      started = true;
      A.onAuthStateChanged(auth, (x) => { if (x) set({ ...fromUser(x), ready: true }); });
      onProgress(scheduleSync);
    }
    syncNow();
    return state;
  } catch (e) {
    set({ ready: true, error: 'Offline: playing on this device for now.' });
    return null;
  }
}

/** Continue as guest (the sign-in screen's other button). */
export async function continueAsGuest() {
  setLoginChoice('guest');
  return startAccount();
}

/* ------------------------------------------------------------------ Google */

/* social.js moves the club seat when we switch to an existing account. */
const switchHooks = [];
/** { before(oldUid), after(newUid) }: called around a switch to a Google account that already exists. */
export function onAccountSwitch(h) { switchHooks.push(h); }

/** The Android app's own sign-in (android-wrappers/shared/signin): silent for returning players. */
const GOOGLE_CLIENT_ID = '649205795156-up7svm7qan80v0ddbi079205287oj6dc.apps.googleusercontent.com';
const shellAuth = () => { try { return window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.BaniantreeSignIn : null; } catch { return null; } };

/**
 * Android app, nobody chosen yet: sign in without being asked. Someone who used Google here before (also before a
 * reinstall) needs no tap; a new player sees Google's one-tap sheet once. Returns like signInWithGoogle, or null.
 */
export async function autoSignIn() {
  const plug = shellAuth();
  if (!plug || loginChoice()) return null;
  try {
    const { idToken } = await plug.signIn({ clientId: GOOGLE_CLIENT_ID, auto: true });
    if (!idToken || loginChoice()) return null; // closed, or already playing as a guest
    const { A } = await firebase();
    return await signInWithGoogle({ credential: A.GoogleAuthProvider.credential(idToken) });
  } catch { return null; }
}

function nativeAuth() {
  try {
    const C = window.Capacitor;
    if (!C?.isNativePlatform?.()) return null;
    return C.Plugins?.FirebaseAuthentication || 'missing';
  } catch { return null; }
}

/** A Google credential from the app's native picker, or null on the web (popup instead). */
async function nativeCredential(A) {
  const shell = shellAuth();
  if (shell) {
    const { idToken } = await shell.signIn({ clientId: GOOGLE_CLIENT_ID });
    if (!idToken) { const e = new Error('cancelled'); e.code = 'auth/cancelled-popup-request'; throw e; }
    return A.GoogleAuthProvider.credential(idToken);
  }
  const plug = nativeAuth();
  if (!plug) return null;
  if (plug === 'missing') { const e = new Error('Google sign-in needs the latest version of the app.'); e.code = 'boost/native-missing'; throw e; }
  const r = await plug.signInWithGoogle({ skipNativeAuth: true });
  const idToken = r?.credential?.idToken;
  if (!idToken) { const e = new Error('No Google token'); e.code = 'auth/cancelled-popup-request'; throw e; }
  return A.GoogleAuthProvider.credential(idToken, r.credential.accessToken);
}

/**
 * Sign in with Google. Returns 'linked' (this guest is now the Google account: same id, nothing
 * moves), 'switched' (that Google account already existed: we switched to it and merged this
 * device's progress in), 'already', 'cancel' or 'error' (see getAccount().error).
 * opts.credential: a ready Google credential (tests and native apps).
 */
export async function signInWithGoogle(opts = {}) {
  set({ error: null });
  let h;
  try { h = await firebase(); } catch { set({ error: 'No connection. Check your internet and try again.' }); return 'error'; }
  const { auth, A } = h;
  let cred = opts.credential || null;
  let result = 'linked';
  try {
    const user = await currentUser();
    if (!user.isAnonymous) { setLoginChoice('google'); return 'already'; }
    cred = cred || (await nativeCredential(A));
    if (cred) await A.linkWithCredential(user, cred);
    else await A.linkWithPopup(user, new A.GoogleAuthProvider());
    await user.reload?.();
  } catch (e) {
    const code = e?.code || '';
    if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
      const existing = A.GoogleAuthProvider.credentialFromError?.(e) || cred;
      if (!existing) { set({ error: 'That Google account is already in use. Please try again.' }); return 'error'; }
      try { await switchTo(h, existing); result = 'switched'; } catch (e2) {
        set({ error: 'Google sign-in did not finish. Please try again.' });
        return 'error';
      }
    } else if (/cancel|closed-by-user|popup-closed|12501/i.test(code + (e?.message || ''))) {
      return 'cancel';
    } else {
      set({
        error: code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow pop-ups and try again.'
          : code === 'boost/native-missing' ? e.message
            : code === 'auth/unauthorized-domain' ? 'Google sign-in is not switched on for this site yet.'
              : 'Google sign-in did not finish. Please try again.',
      });
      return 'error';
    }
  }
  setLoginChoice('google');
  const u = auth.currentUser;
  if (u) set({ ...fromUser(u), ready: true });
  await syncNow();
  return result;
}

async function switchTo(h, cred) {
  const { auth, A } = h;
  const oldUid = auth.currentUser?.uid;
  for (const k of switchHooks) { try { await k.before?.(oldUid); } catch { /* best effort */ } }
  await A.signInWithCredential(auth, cred);
  set({ ...fromUser(auth.currentUser), ready: true });
  await syncNow(); // this device's progress merges into the account's
  for (const k of switchHooks) { try { await k.after?.(auth.currentUser.uid); } catch { /* best effort */ } }
  await syncNow(); // the club seat may have moved
}

/** Sign out of Google. A fresh guest starts; this device keeps its progress. */
export async function signOutAccount() {
  const { auth, A } = await firebase();
  try { await shellAuth()?.signOut(); } catch { /* ignore */ }
  const plug = nativeAuth();
  if (plug && plug !== 'missing') { try { await plug.signOut(); } catch { /* ignore */ } }
  await A.signOut(auth);
  save('club', null);
  setLoginChoice('guest');
  lastPushed = '';
  const u = (await A.signInAnonymously(auth)).user;
  set({ ...fromUser(u), ready: true });
}

/** For tests. */
export function _resetAccount() { state = { ...BLANK }; lastPushed = ''; }
