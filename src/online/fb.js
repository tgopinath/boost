// One shared Firebase handle for BOOST: online rooms, clubs, gifts and the Baniantree account.
// Loaded only when something needs it, so offline play never waits on the network.
//
// Local testing only: on localhost, ?emu=1 points everything at the Auth (9098) and Firestore
// (8188) emulators of the demo project "demo-boost" (see firebase/firebase.json). Never real data.

import { FIREBASE_CONFIG, FIREBASE_SDK } from './firebase-config.js';

export const EMU = { host: '127.0.0.1', auth: 9098, firestore: 8188, projectId: 'demo-boost' };

export function emulated() {
  try {
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    if (!local) return false;
    if (new URLSearchParams(location.search).get('emu') === '1') sessionStorage.setItem('boost.emu', '1');
    return sessionStorage.getItem('boost.emu') === '1';
  } catch { return false; }
}

let handle = null;

/** For tests (node): use these modules and this app instead of loading the web SDK. */
export function useFirebase(h) { handle = Promise.resolve(h); }

/** { app, auth, db, A (auth module), F (firestore module), emulated } */
export function firebase() {
  if (!handle) {
    handle = (async () => {
      const [{ initializeApp, getApps }, A, F] = await Promise.all([
        import(`${FIREBASE_SDK}/firebase-app.js`),
        import(`${FIREBASE_SDK}/firebase-auth.js`),
        import(`${FIREBASE_SDK}/firebase-firestore.js`),
      ]);
      const emu = emulated();
      const cfg = emu ? { ...FIREBASE_CONFIG, projectId: EMU.projectId } : FIREBASE_CONFIG;
      const app = getApps().find((a) => a.name === 'boost') || initializeApp(cfg, 'boost');
      const auth = A.getAuth(app);
      const db = F.getFirestore(app);
      if (emu && !auth.emulatorConfig) {
        A.connectAuthEmulator(auth, `http://${EMU.host}:${EMU.auth}`, { disableWarnings: true });
        F.connectFirestoreEmulator(db, EMU.host, EMU.firestore);
      }
      return { app, auth, db, A, F, emulated: emu };
    })().catch((e) => { handle = null; throw e; });
  }
  return handle;
}

/** The signed-in user, signing in as a guest (anonymous) when nobody is. */
export async function currentUser() {
  const h = await firebase();
  if (h.auth.authStateReady) await h.auth.authStateReady();
  return h.auth.currentUser || (await h.A.signInAnonymously(h.auth)).user;
}
