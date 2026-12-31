// Headless browser test: plays BOOST against bots in the new modes, and a mock online room.
// Usage: python3 -m http.server 5317   then   node tools/e2e.mjs [url]
// Needs playwright-core (via NODE_PATH or a local install) and Google Chrome.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = require('playwright-core');
const BASE = process.argv[2] || 'http://localhost:5317/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });
// Every context: past the guest-or-Google screen (tested in firebase/e2e), and no live Firebase or
// Baniantree SDK traffic. Mock rooms (?mock=1) don't need either.
const newContext = browser.newContext.bind(browser);
browser.newContext = async (opts) => {
  const ctx = await newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem('boost.v1.login', '"guest"'); } catch { /* opaque origin */ } });
  await ctx.route(/(gstatic\.com\/firebasejs|games\.baniantreee\.com|(?<!fonts\.)googleapis\.com)/, (r) => r.abort());
  return ctx;
};
const errors = [];
let failed = 0;

function check(ok, msg) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failed++;
}

async function newPage(ctx, url = BASE) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/fonts|favicon|baniantree|ERR_/i.test(m.text())) errors.push(m.text()); });
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await wait(700);
  return p;
}
const phone = () => browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/** Plays until a result screen shows. Uses special cards now and then. */
async function autoplay(p, { maxMs = 150000, special = 0.3 } = {}) {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    if (await p.$('.result-main')) return true;
    const reveal = await p.$('[data-act=reveal]');
    if (reveal) { await reveal.click(); await wait(150); continue; }
    const boost = await p.$('.btn-boost:not([disabled])');
    if (boost) { await boost.click().catch(() => {}); await wait(300); continue; }
    const sp = await p.$('.special:not(:disabled):not(.is-armed)');
    if (sp && Math.random() < special) await sp.click().catch(() => {});
    const pass = await p.$('[data-act=pass]:not([disabled])');
    if (pass) { await pass.click().catch(() => {}); await wait(200); continue; }
    const card = await p.$('.hand-grid button:not(.is-locked)');
    if (card && !(await p.$('.hand-grid .is-picked'))) await card.click().catch(() => {});
    await wait(150);
  }
  return false;
}

async function setRules(p, picks) {
  await p.click('[data-act=house-rules]');
  await wait(200);
  for (const [rule, v] of picks) await p.click(`[data-rule=${rule}][data-v='${JSON.stringify(v)}']`);
  await p.click('footer [data-act=back]');
  await wait(200);
}

/* ---------------- home, daily bonus, profile, daily challenge */
{
  const ctx = await phone();
  const p = await newPage(ctx);
  check(!!(await p.$('.level-chip')), 'home shows the level chip');
  check(/Daily bonus/.test(await p.textContent('#toast').catch(() => '')), 'daily bonus toast on first visit');
  check(!!(await p.$('[data-act=daily]')), 'home shows the daily challenge');
  await p.click('.level-chip'); await wait(400);
  check(/Level 1/.test(await p.textContent('.profile-head')), 'profile shows the level');
  await p.click('[data-act=back]'); await wait(300);

  const dailyTitle = await p.textContent('.daily-text b');
  await p.click('[data-act=daily]'); await wait(800);
  check(/Daily #/.test(await p.textContent('.table-title')), 'daily challenge table opens');
  check(await autoplay(p), 'daily challenge plays to a result');
  check(!!(await p.$('.xp-card')), 'daily result shows XP');
  await p.click('[data-act=home]'); await wait(400);
  check((await p.textContent('.daily-text b')) === dailyTitle, 'daily card stays on the same challenge');
  check(!/Not played yet/.test(await p.textContent('.daily-state')), 'daily card shows today\'s result');
  await ctx.close();
}

/* ---------------- coins: wallet chip, shop, buying, wearing, no sideways scroll */
for (const vp of [{ width: 360, height: 740 }, { width: 820, height: 1180 }]) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: vp.width < 700, hasTouch: vp.width < 700 });
  const p = await newPage(ctx);
  const wide = async () => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  const coins = async () => Number(await p.textContent('.coin-chip b'));
  check((await coins()) === 10, `${vp.width}px: home shows 10 coins after the first daily bonus`);
  await p.click('.coin-chip'); await wait(400);
  check(!(await wide()), `${vp.width}px: shop has no sideways scroll`);
  await p.click('[data-item=back-gold]'); await wait(300);
  check(/more coins/.test(await p.textContent('#toast')) && (await coins()) === 10, `${vp.width}px: can't buy without enough coins`);
  await p.click('[data-act=back]'); await wait(300);
  await p.click('[data-act=play]'); await wait(300);
  await p.click('[data-act=start]'); await wait(900);
  check(await autoplay(p), `${vp.width}px: a game plays to a result`);
  check(/coins/.test(await p.textContent('.xp-card')), `${vp.width}px: result shows coins earned`);
  check(!(await wide()), `${vp.width}px: result has no sideways scroll`);
  await p.click('.xp-card [data-act=shop]'); await wait(400);
  check(!!(await p.$('.shop-grid')), `${vp.width}px: the result opens the shop`);
  if ((await coins()) < 50) {
    // A lost game pays 8; add what a few more games would, then come back to the shop.
    await p.evaluate(async () => { (await import('./src/progress.js')).addCoins(50); });
    await p.reload(); await wait(700);
    await p.click('.coin-chip'); await wait(400);
  }
  const have = await coins();
  await p.click('[data-item=table-emerald]'); await wait(300);
  check((await coins()) === have - 50, `${vp.width}px: buying spends the price`);
  check(await p.evaluate(() => document.body.classList.contains('table-emerald')), `${vp.width}px: the bought table is worn`);
  await p.reload(); await wait(700);
  check(await p.evaluate(() => document.body.classList.contains('table-emerald')), `${vp.width}px: purchase survives a reload`);
  await ctx.close();
}

/* ---------------- house rules: 3-card hands, specials, 2v2 teams, target score */
{
  const ctx = await phone();
  const p = await newPage(ctx);
  await p.click('[data-act=play]'); await wait(300);
  await setRules(p, [['mode', 'teams'], ['handSize', 3], ['specials', true], ['target', 50], ['rounds', 'short']]);
  check(/2v2 teams · 3 cards · to 50 points/.test(await p.textContent('.rules-line')), 'setup shows the house rules');
  await p.click('[data-act=start]'); await wait(900);
  check((await p.$$('.hand-grid .card')).length === 3, 'hands have 3 cards');
  check((await p.$$('.seat .team-badge')).length === 3, 'seats show team badges');
  check(/Team/.test(await p.textContent('.hand-name')), 'your team is shown under the hand');
  check(await autoplay(p, { special: 0.6 }), 'team game plays to a result');
  check(/Match to 50/.test(await p.textContent('#board')), 'result shows the match board');
  await ctx.close();
}

/* ---------------- series */
{
  const ctx = await phone();
  const p = await newPage(ctx);
  await p.click('[data-act=play]'); await wait(300);
  await setRules(p, [['mode', 'series2'], ['rounds', 'short']]);
  await p.click('[data-act=start]'); await wait(900);
  check(await autoplay(p), 'series game 1 plays to a result');
  check(!!(await p.$('.series-rows')), 'result shows series standings');
  const label = await p.textContent('[data-act=again]');
  check(/Next game|New series/.test(label), `series button reads "${label.trim()}"`);
  await ctx.close();
}

/* ---------------- knockout */
{
  const ctx = await phone();
  const p = await newPage(ctx);
  await p.click('[data-act=play]'); await wait(300);
  await p.click('[data-act=add]'); await wait(200); // 5 players, so there are byes
  await setRules(p, [['mode', 'knockout'], ['rounds', 'short']]);
  await p.click('[data-act=start]'); await wait(600);
  check(!!(await p.$('.bracket')), 'knockout shows the bracket');
  const play = await p.$('[data-act=play-match]');
  check(!!play, 'knockout offers the next match');
  if (play) {
    await play.click(); await wait(900);
    check((await p.$$('.seat')).length === 1, 'a knockout match is one-on-one');
    check(await autoplay(p), 'knockout match plays to a result');
    check(!!(await p.$('.bracket')), 'result shows the bracket');
  }
  await ctx.close();
}

/* ---------------- online room (mock store): host + guest, teams and specials */
{
  const ctx = await phone();
  const host = await newPage(ctx, `${BASE}?mock=1`);
  await host.click('[data-act=host]'); await wait(800);
  const code = (await host.textContent('.room-code')).replace(/\s+/g, '');
  check(/^[A-Z0-9]{5}$/.test(code), `host opened room ${code}`);
  const guest = await newPage(ctx, `${BASE}?mock=1&room=${code}`);
  await guest.fill('#name', 'Guest');
  await guest.click('[type=submit]'); await wait(800);
  await host.click('[data-act=add-bot]'); await wait(200);
  await host.click('[data-act=add-bot]'); await wait(400);
  await setRules(host, [['mode', 'teams'], ['specials', true], ['rounds', 'short']]);
  await host.click('[data-act=start]'); await wait(1500);
  check((await guest.$$('.hand-grid .card')).length === 4, 'guest was dealt a hand');
  check((await guest.$$('.seat .team-badge')).length === 3, 'guest sees teams');
  const [a, b] = await Promise.all([autoplay(host, { special: 0.5 }), autoplay(guest, { special: 0.5 })]);
  check(a && b, 'online team game reaches a result on both phones');
  check(/Team points/.test(await guest.textContent('.result-main')), 'online result shows team points');
  await ctx.close();
}

/* ---------------- online knockout (mock store): whoever sits out watches the bracket */
{
  const ctx = await phone();
  const host = await newPage(ctx, `${BASE}?mock=1`);
  await host.click('[data-act=host]'); await wait(800);
  const code = (await host.textContent('.room-code')).replace(/\s+/g, '');
  const guest = await newPage(ctx, `${BASE}?mock=1&room=${code}`);
  await guest.fill('#name', 'Guest');
  await guest.click('[type=submit]'); await wait(800);
  await host.click('[data-act=add-bot]'); await wait(400);
  await setRules(host, [['mode', 'knockout'], ['rounds', 'short']]);
  await host.click('[data-act=start]'); await wait(1500);
  const playing = (await host.$('.hand-grid')) ? 1 : 0;
  const guestPlaying = (await guest.$('.hand-grid')) ? 1 : 0;
  const watching = (await host.$('.bracket')) || (await guest.$('.bracket'));
  check(playing + guestPlaying >= 1, 'at least one phone is dealt into the first knockout match');
  check(playing + guestPlaying === 2 || !!watching, 'the phone sitting out watches the bracket');
  const [a, b] = await Promise.all([autoplay(host), autoplay(guest)]);
  check(a && b, 'online knockout match reaches a result on both phones');
  check(!!(await guest.$('.bracket')), 'online result shows the bracket');
  await ctx.close();
}

await browser.close();
check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
