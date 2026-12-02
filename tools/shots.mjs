// Portfolio screenshots of the live BOOST site: 600-wide phone JPEGs in prototype/shots/
// and a 1440x900 desktop shot at prototype/web.jpg.
// Usage: node tools/shots.mjs [url]   (needs playwright-core and Google Chrome)
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright-core'); }
catch { pw = require(path.join(process.env.HOME, 'Documents/uxbench/node_modules/playwright-core')); }
const URL = process.argv[2] || 'https://boost-card-game.vercel.app/';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'prototype');
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });
let errors = 0;

async function shoot(file, viewport, steps, mobile = true) {
  const ctx = await browser.newContext(mobile
    ? { viewport, deviceScaleFactor: 600 / viewport.width, isMobile: true, hasTouch: true }
    : { viewport });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(URL, { waitUntil: 'networkidle' });
  await wait(900);
  await steps(p);
  await p.screenshot({ path: file, type: 'jpeg', quality: 86 });
  if (errs.length) { errors++; console.log(path.basename(file), 'console errors:', errs); }
  await ctx.close();
}
const phone = (name, steps) => shoot(path.join(OUT, 'shots', name + '.jpg'), { width: 390, height: 844 }, steps);

// Starts a game and picks the first card in the hand, so the Pass button is live.
async function startGame(p, mix = false) {
  await p.click('[data-act=play]'); await wait(400);
  if (mix) { await p.click('[data-act=mix]'); await wait(300); }
  await p.click('[data-act=start]'); await wait(1600);
  await p.locator('.hand-grid button').first().click(); await wait(500);
}

await phone('home', async () => {});
await phone('setup', async p => { await p.click('[data-act=play]'); await wait(500); });
await phone('table', async p => { await startGame(p); });
await phone('mixed', async p => { await startGame(p, true); });
await phone('decks', async p => { await p.click('[data-act=decks]'); await wait(500); });

await shoot(path.join(OUT, 'web.jpg'), { width: 1440, height: 900 }, async p => { await startGame(p, true); }, false);
await shoot(path.join(OUT, 'web-home.jpg'), { width: 1440, height: 900 }, async () => {}, false);
await browser.close();
console.log('shots written to', OUT, errors ? `(${errors} with console errors)` : '(no console errors)');
