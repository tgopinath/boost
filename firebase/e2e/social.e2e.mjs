// End-to-end against the emulators (never real Firebase): two guests on 360 px phones.
// Ana signs in as a guest and founds a club, Bo joins with the code, Ana sends Bo a gift,
// Bo claims it from the inbox. Also checks nothing scrolls sideways at 360 px and on a tablet.
//
//   cd firebase && npm run e2e            (starts the auth + firestore emulators itself)
//   SHOTS=/some/dir npm run e2e           (where the 360 px screenshots go; default ./shots)
//
// Needs Google Chrome. Requests to the live Baniantree SDK and to any googleapis.com host are
// blocked, so the page can only talk to the local emulators.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PORT = Number(process.env.PORT || 5341);
const BASE = `http://localhost:${PORT}/?emu=1`;
const SHOTS = process.env.SHOTS || fileURLToPath(new URL('../shots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed++; };

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
await wait(800);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];

async function phone(label, viewport = { width: 360, height: 740 }) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 700, hasTouch: viewport.width < 700, serviceWorkers: 'block' });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'games.baniantreee.com' || u.hostname.endsWith('googleapis.com') || u.hostname.endsWith('firebaseapp.com')) {
      if (u.hostname === 'fonts.googleapis.com') return route.continue();
      return route.abort();
    }
    return route.continue();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/fonts|favicon|baniantree|ERR_|net::|Failed to load resource/i.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  return { ctx, p };
}
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const text = (p, sel) => p.textContent(sel).catch(() => '');

try {
  /* ---------------- Ana: sign-in choice, continue as guest, found a club */
  const A = await phone('Ana');
  await A.p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await A.p.waitForSelector('.signin-panel');
  check(/Sign in with Google/.test(await text(A.p, '.signin-panel')), 'first visit shows Sign in with Google');
  check(/Continue as guest/.test(await text(A.p, '.signin-panel')), 'first visit shows Continue as guest');
  check(await noSideScroll(A.p), 'sign-in fits 360 px');
  await A.p.screenshot({ path: `${SHOTS}/signin-360.png` });
  await A.p.click('[data-act=guest]');
  await A.p.waitForSelector('.home-actions');
  check(true, 'guest lands on home');
  await A.p.click('[data-act=clubs]');
  await A.p.waitForSelector('#join-form');
  await A.p.click('[data-tab=create]');
  await A.p.fill('#club-name', 'Night Owls');
  await A.p.click('[data-emblem="🦉"]');
  await A.p.fill('#create-name', 'Ana');
  await A.p.click('#create-form [type=submit]');
  await A.p.waitForSelector('.club-head', { timeout: 15000 });
  const code = (await A.p.getAttribute('.club-code', 'aria-label')).replace('Club code ', '');
  check(/^[A-HJ-NP-Z2-9]{6}$/.test(code), `club founded with code ${code}`);

  /* ---------------- Bo: guest, joins with the code */
  const B = await phone('Bo');
  await B.p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await B.p.waitForSelector('.signin-panel');
  await B.p.click('[data-act=guest]');
  await B.p.waitForSelector('.home-actions');
  await B.p.click('[data-act=clubs]');
  await B.p.waitForSelector('#join-form');
  await B.p.fill('#club-code', code.toLowerCase());
  await B.p.fill('#join-name', 'Bo');
  await B.p.click('#join-form [type=submit]');
  await B.p.waitForSelector('.club-head', { timeout: 15000 });
  await B.p.waitForFunction(() => document.querySelectorAll('.member-row').length === 2);
  check(/2\/30 members/.test(await text(B.p, '.club-head')), 'Bo sees 2/30 members');
  check(await noSideScroll(B.p), 'club page fits 360 px (Bo)');

  /* ---------------- Ana sees Bo, reacts, sends a gift */
  await A.p.waitForFunction(() => document.querySelectorAll('.member-row').length === 2, null, { timeout: 15000 });
  check(/Bo/.test(await text(A.p, '.member-list')), 'Ana sees Bo join (live)');
  await A.p.click('[data-react="🔥"]');
  await A.p.waitForSelector('.member-row.is-me .member-react');
  check(true, 'Ana sets a fixed reaction');
  await A.p.click('.gift-btn:not([disabled])');
  await A.p.waitForSelector('.gift-grid');
  check(await noSideScroll(A.p), 'gift sheet fits 360 px');
  await A.p.click('[data-act=send-gift]');
  await A.p.waitForSelector('.gift-btn[disabled]', { timeout: 15000 });
  check(/Gift sent/.test(await text(A.p, '#toast')), 'Ana sees "Gift sent"');
  check(/Gifts left today: 4 of 5/.test(await text(A.p, '.scroll')), 'Ana has 4 gifts left today');
  await A.p.waitForTimeout(3400); // let the toast go before the screenshot
  await A.p.evaluate(() => window.scrollTo(0, 0));
  check(await noSideScroll(A.p), 'club page fits 360 px (Ana)');
  await A.p.screenshot({ path: `${SHOTS}/club-360.png`, fullPage: true });
  await A.p.click('[data-tab=ranking]');
  await A.p.waitForSelector('.lb-note, .lb-list');
  check(true, 'club ranking tab opens');

  /* ---------------- Bo: badge on home, inbox, claim with thanks */
  await B.p.click('[data-act=back]');
  await B.p.waitForSelector('.home-actions');
  await B.p.waitForSelector('#gift-count:not([hidden])', { timeout: 15000 });
  check((await text(B.p, '#gift-count')) === '1', 'home shows 1 gift waiting');
  const coinsBefore = Number(await text(B.p, '.coin-chip b'));
  await B.p.click('[data-act=gifts]');
  await B.p.waitForSelector('.gift-row', { timeout: 15000 });
  check(/25 coins/.test(await text(B.p, '.gift-row')) && /from Ana/.test(await text(B.p, '.gift-row')), 'inbox lists 25 coins from Ana');
  check(await noSideScroll(B.p), 'gift inbox fits 360 px');
  await B.p.screenshot({ path: `${SHOTS}/gift-inbox-360.png`, fullPage: true });
  await B.p.click('[data-claim]');
  await B.p.waitForSelector('[data-thanks]');
  await B.p.click('[data-thanks="🙌"]');
  await B.p.screenshot({ path: `${SHOTS}/gift-claim-360.png` });
  await B.p.click('[data-act=do-claim]');
  await B.p.waitForFunction(() => !document.querySelector('.gift-row'), null, { timeout: 15000 });
  check(/\+25 coins/.test(await text(B.p, '#toast')), 'Bo is told +25 coins');
  check(Number(await text(B.p, '#gift-balance')) === coinsBefore + 25, 'Bo\'s balance went up by 25');
  check(/No gifts waiting/.test(await text(B.p, '.scroll')), 'inbox is empty after claiming');

  /* ---------------- Ana sees the thank-you */
  await A.p.click('[data-tab=members]');
  await A.p.click('[data-act=gifts]');
  await A.p.waitForSelector('.thanks-list', { timeout: 15000 });
  check(/🙌/.test(await text(A.p, '.thanks-list')), 'Ana sees Bo\'s 🙌 thank-you');

  /* ---------------- the same screens on a tablet */
  const T = await phone('Tablet', { width: 820, height: 1180 });
  await T.p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await T.p.waitForSelector('.signin-panel');
  check(await noSideScroll(T.p), 'sign-in fits a tablet');
  await T.p.click('[data-act=guest]');
  await T.p.waitForSelector('.home-actions');
  await T.p.click('[data-act=clubs]');
  await T.p.waitForSelector('#join-form');
  await T.p.fill('#club-code', code);
  await T.p.fill('#join-name', 'Tab');
  await T.p.click('#join-form [type=submit]');
  await T.p.waitForSelector('.club-head', { timeout: 15000 });
  await T.p.waitForFunction(() => document.querySelectorAll('.member-row').length === 3);
  check(await noSideScroll(T.p), 'club page fits a tablet');
  await T.p.screenshot({ path: `${SHOTS}/club-tablet.png`, fullPage: true });
  await T.p.click('[data-act=back]');
  await T.p.click('[data-act=profile]');
  await T.p.waitForSelector('#account-actions .btn-google', { timeout: 15000 });
  check(/guest/i.test(await text(T.p, '#account-line')), 'profile offers Google sign-in to a guest');
} catch (e) {
  console.log('FAIL', e.message);
  failed++;
}

check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
server.kill();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
