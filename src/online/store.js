// A tiny document store used by online rooms. Two backends with the same API:
//   • firebase – Firestore + anonymous sign-in (the real thing)
//   • mock     – localStorage shared between tabs of one browser, for testing rooms
//                without a network. Turn it on with ?mock=1.
//
// API: ready() → uid · get(path) · set(path, data, merge) · del(path) · list(colPath)
//      watchDoc(path, cb) → unsubscribe · watchCol(colPath, cb) → unsubscribe

import { FIREBASE_CONFIG, FIREBASE_SDK } from './firebase-config.js';
import { uid as makeId } from '../util.js';

/** Firestore rejects undefined; everything we store is plain JSON anyway. */
const clean = (data) => JSON.parse(JSON.stringify(data));

export class StoreError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function explain(err) {
  const code = err?.code || '';
  if (code.includes('admin-restricted') || code.includes('operation-not-allowed')) {
    return 'Online rooms are not switched on yet: anonymous sign-in is off in Firebase.';
  }
  if (code.includes('permission-denied')) {
    return "Firebase refused the request. The BOOST room rules may not be published yet, or this room isn't open to you.";
  }
  if (code.includes('unavailable') || code.includes('network')) return 'No connection. Check your internet and try again.';
  return err?.message || 'Something went wrong with the online room.';
}

let storePromise = null;

export function getStore() {
  if (!storePromise) {
    let mock = false;
    try {
      if (new URLSearchParams(location.search).get('mock') === '1') sessionStorage.setItem('boost.mock', '1');
      mock = sessionStorage.getItem('boost.mock') === '1';
    } catch { /* storage blocked */ }
    storePromise = (mock ? mockStore() : firebaseStore()).catch((e) => { storePromise = null; throw e; });
  }
  return storePromise;
}

/* ------------------------------------------------------------------ firebase */

async function firebaseStore() {
  const [{ initializeApp, getApps }, auth, fs] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-auth.js`),
    import(`${FIREBASE_SDK}/firebase-firestore.js`),
  ]);
  const app = getApps().find((a) => a.name === 'boost') || initializeApp(FIREBASE_CONFIG, 'boost');
  const a = auth.getAuth(app);
  const db = fs.getFirestore(app);
  const user = a.currentUser || (await auth.signInAnonymously(a)).user;
  const ref = (p) => fs.doc(db, p);
  const snapRows = (snap) => snap.docs.map((d) => ({ id: d.id, data: d.data() }));

  return {
    kind: 'firebase',
    uid: user.uid,
    get: async (p) => { const s = await fs.getDoc(ref(p)); return s.exists() ? s.data() : null; },
    set: (p, data, merge = false) => fs.setDoc(ref(p), clean(data), { merge }),
    create: (p, data) => fs.setDoc(ref(p), clean(data)),
    del: (p) => fs.deleteDoc(ref(p)),
    list: async (p) => snapRows(await fs.getDocs(fs.collection(db, p))),
    watchDoc: (p, cb, onErr) => fs.onSnapshot(ref(p), (s) => cb(s.exists() ? s.data() : null), onErr),
    watchCol: (p, cb, onErr) => fs.onSnapshot(fs.collection(db, p), (s) => cb(snapRows(s)), onErr),
  };
}

/* ------------------------------------------------------------------ mock */

async function mockStore() {
  const PFX = 'boost.mockdb/';
  let me = sessionStorage.getItem('boost.mock.uid');
  if (!me) { me = makeId('u'); sessionStorage.setItem('boost.mock.uid', me); }
  const listeners = new Set(); // { path, col, cb }
  const read = (p) => { const v = localStorage.getItem(PFX + p); return v ? JSON.parse(v) : null; };
  const rows = (col) => Object.keys(localStorage)
    .filter((k) => k.startsWith(`${PFX}${col}/`) && !k.slice(PFX.length + col.length + 1).includes('/'))
    .sort()
    .map((k) => ({ id: k.slice(PFX.length + col.length + 1), data: JSON.parse(localStorage.getItem(k)) }));
  const notify = (path) => {
    const col = path.slice(0, path.lastIndexOf('/'));
    for (const l of listeners) {
      if (l.path === path) l.cb(read(path));
      if (l.col === col) l.cb(rows(col));
    }
  };
  addEventListener('storage', (e) => { if (e.key?.startsWith(PFX)) notify(e.key.slice(PFX.length)); });
  const write = (p, v) => {
    if (v === null) localStorage.removeItem(PFX + p); else localStorage.setItem(PFX + p, JSON.stringify(v));
    queueMicrotask(() => notify(p)); // same tab; other tabs get the storage event
  };
  const lag = () => new Promise((r) => setTimeout(r, 30)); // a little network-like delay

  return {
    kind: 'mock',
    uid: me,
    get: async (p) => { await lag(); return read(p); },
    set: async (p, data, merge = false) => { await lag(); write(p, merge ? { ...(read(p) || {}), ...clean(data) } : clean(data)); },
    create: async (p, data) => {
      await lag();
      if (read(p)) throw new StoreError('permission-denied', 'Document exists');
      write(p, clean(data));
    },
    del: async (p) => { await lag(); write(p, null); },
    list: async (p) => { await lag(); return rows(p); },
    watchDoc: (p, cb) => {
      const l = { path: p, cb }; listeners.add(l); setTimeout(() => cb(read(p)), 0);
      return () => listeners.delete(l);
    },
    watchCol: (p, cb) => {
      const l = { col: p, cb }; listeners.add(l); setTimeout(() => cb(rows(p)), 0);
      return () => listeners.delete(l);
    },
  };
}
