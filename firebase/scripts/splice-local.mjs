// Local only: puts the current boost.rules into firestore.rules, built from the last known
// live rules (firestore.live-snapshot.local.rules, git-ignored), so tests run against the whole shared file.
// Never touches Firebase. Deploying goes through merge-rules.mjs, which re-reads the live rules.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { withBlock } from './block.mjs';

// The real live file holds other apps' rules, so it stays out of this public repo (git-ignored).
// A fresh clone falls back to a small stand-in; tests that need the Baniantree account block skip then.
const local = new URL('../firestore.live-snapshot.local.rules', import.meta.url);
const snap = readFileSync(existsSync(local) ? local : new URL('../shared-skeleton.rules', import.meta.url), 'utf8');
writeFileSync(new URL('../firestore.rules', import.meta.url), withBlock(snap));
console.log('Spliced boost.rules into firebase/firestore.rules (local only)');
