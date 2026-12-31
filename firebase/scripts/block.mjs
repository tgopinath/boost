// Shared by merge-rules.mjs and splice-local.mjs: puts BOOST's block into a full rules file.
// Every other app's block is kept byte for byte.
import { readFileSync } from 'node:fs';

export const BEGIN = '    // ── BOOST (begin)';
export const END = '    // ── BOOST (end)';
export const block = () => readFileSync(new URL('../boost.rules', import.meta.url), 'utf8').trimEnd();

export function withBlock(rules, b = block()) {
  if (!rules.includes('service cloud.firestore')) throw new Error('Not a Firestore rules file');
  const a = rules.indexOf(BEGIN);
  if (a >= 0) {
    const e = rules.indexOf(END, a);
    if (e < 0) throw new Error('BOOST (begin) without BOOST (end)');
    return rules.slice(0, a) + b + rules.slice(e + END.length);
  }
  // First time: insert before the shared users/{uid} rule (or the catch-all), like the other apps.
  const users = rules.indexOf('    match /users/{uid}/{rest=**}');
  const anchor = users >= 0 ? users : rules.indexOf('    match /{document=**}');
  if (anchor < 0) throw new Error('No anchor found in the rules');
  return rules.slice(0, anchor) + b + '\n\n' + rules.slice(anchor);
}
