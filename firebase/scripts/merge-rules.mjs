// The Firestore rules of gopinath-apps are shared by several apps. This fetches the LIVE
// rules, replaces only the BOOST block (or adds it the first time) and writes
// firestore.rules, plus a backup of what was live. Run it right before deploying:
//   npm run deploy:rules   (merge + firebase deploy --only firestore:rules)
import { writeFileSync } from 'node:fs';
import { withFirebaseMcp } from './firebase-mcp.mjs';
import { withBlock } from './block.mjs';

const live = await withFirebaseMcp((call) => call('firebase_get_security_rules', { type: 'firestore' }));
if (!live.includes('service cloud.firestore')) throw new Error('Could not read the live rules:\n' + live);
writeFileSync(new URL('../firestore.live-backup.rules', import.meta.url), live);
writeFileSync(new URL('../firestore.rules', import.meta.url), withBlock(live));
console.log('Wrote firebase/firestore.rules (live backup in firebase/firestore.live-backup.rules)');
