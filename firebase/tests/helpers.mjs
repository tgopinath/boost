// Test helpers: every "player" is a real Firebase client signed in to the Auth emulator, with
// its own localStorage, so the game's own src/social.js and src/account.js run against the
// Firestore emulator exactly as in the browser. Admin setup uses rules-unit-testing.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import * as A from 'firebase/auth';
import * as F from 'firebase/firestore';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';

export const PROJECT = 'demo-boost';
export const HOST = '127.0.0.1';
export const AUTH_PORT = 9098;
export const FS_PORT = 8188;
export { A, F };
F.setLogLevel('silent');

export function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}
globalThis.localStorage = memStorage();
globalThis.sessionStorage = memStorage();

// The game modules (imported after the storage shim above).
export const fb = await import('../../src/online/fb.js');
export const social = await import('../../src/social.js');
export const account = await import('../../src/account.js');
export const progress = await import('../../src/progress.js');

let envP = null;
export function env() {
  envP ??= initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: HOST, port: FS_PORT },
  });
  return envP;
}

export async function clearAll() {
  const e = await env();
  // The emulator now and then cancels a clear while client streams close; once more is enough.
  await e.clearFirestore().catch(() => new Promise((r) => setTimeout(r, 300)).then(() => e.clearFirestore()));
  await fetch(`http://${HOST}:${AUTH_PORT}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
}

/** Writes with the rules off (test setup only). */
export async function admin(fn) {
  const e = await env();
  await e.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));
}

let n = 0;
/** A new player: own Firebase app, signed in as a guest, own localStorage. */
export async function player(name = `P${n + 1}`) {
  const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, authDomain: `${PROJECT}.firebaseapp.com` }, `p${++n}`);
  const auth = A.getAuth(app);
  A.connectAuthEmulator(auth, `http://${HOST}:${AUTH_PORT}`, { disableWarnings: true });
  const db = F.getFirestore(app);
  F.connectFirestoreEmulator(db, HOST, FS_PORT);
  await A.signInAnonymously(auth);
  return { name, app, auth, db, A, F, ls: memStorage(), get uid() { return auth.currentUser.uid; } };
}

/** Makes the game modules act as this player. */
export function as(p) {
  globalThis.localStorage = p.ls;
  fb.useFirebase({ app: p.app, auth: p.auth, db: p.db, A, F, emulated: true });
  return p;
}

/** A fake Google credential the Auth emulator accepts. */
export const googleCred = (sub, email = `${sub}@example.com`) =>
  A.GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true, name: `Google ${sub}` }));

export async function denied(p) {
  try { await p; } catch (e) {
    if (String(e?.code).includes('permission-denied') || e?.code === 'boost/limit') return true;
    throw e;
  }
  throw new Error('expected the write to be refused');
}
export const day = () => social.dayNo();
export const week = () => social.weekNo();
