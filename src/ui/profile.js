// Profile: level and XP, coins, streaks, trophies, this device's leaderboard and the account line.

import { getProgress, levelProgress, dailyBonusFor, coinBalance } from '../progress.js';
import { btAccount } from '../baniantree.js';
import { load } from '../storage.js';
import { esc } from '../util.js';
import { scoreboardHTML } from './table-view.js';
import { coinIcon, toast } from './extras.js';
import { startAccount, getAccount, signOutAccount, loginChoice } from '../account.js';
import { googleButton, runGoogle } from './signin.js';

export function profileScreen(el, { onBack, onShop }) {
  const p = getProgress();
  const lp = levelProgress(p.xp);
  const scores = load('scores', {}) || {};
  const rows = Object.entries(scores)
    .filter(([k, v]) => Number.isFinite(v) && v > 0 && !k.startsWith('team:'))
    .map(([name, points]) => ({ name, points }))
    .sort((a, b) => b.points - a.points)
    .slice(0, 10);
  const trophies = Object.entries(p.trophies).sort((a, b) => b[1].at - a[1].at);
  const dailyDays = Object.values(p.daily.results);
  el.innerHTML = `
  <div class="screen">
    <header class="bar"><button class="icon-btn" data-act="back" aria-label="Back">‹</button><h1>Profile</h1><span class="bar-spacer"></span></header>
    <main class="scroll">
      <section class="panel profile-head">
        <div class="big-level my-frame" aria-hidden="true">${lp.level}</div>
        <div class="profile-xp">
          <h2>Level ${lp.level}</h2>
          <div class="xpbar big" aria-hidden="true"><i style="width:${lp.pct}%"></i></div>
          <p class="hint">${lp.into} / ${lp.span} XP to level ${lp.level + 1} · ${p.xp} XP in all</p>
        </div>
      </section>
      <section class="panel profile-wallet">
        <div class="panel-head">
          <h2 class="wallet-sum">${coinIcon()}<span><b>${coinBalance()}</b> coins</span></h2>
          ${onShop ? '<button class="btn" data-act="shop">Shop</button>' : ''}
        </div>
        <p class="hint">${p.wallet.owned.length} item${p.wallet.owned.length === 1 ? '' : 's'} bought · ${p.wallet.earned} coins earned in all</p>
      </section>
      <section class="panel">
        <h2>Streaks</h2>
        <div class="stat-grid">
          <div><b>🔥 ${p.streak || 0}</b><span>day login streak</span></div>
          <div><b>+${dailyBonusFor((p.streak || 0) + 1)}</b><span>XP bonus tomorrow</span></div>
          <div><b>${p.daily.streak || 0}</b><span>daily wins in a row</span></div>
          <div><b>${dailyDays.filter((d) => d.won).length}/${dailyDays.length}</b><span>dailies won (2 weeks)</span></div>
          <div><b>${p.games}</b><span>games played</span></div>
          <div><b>${p.wins}</b><span>BOOSTs</span></div>
        </div>
      </section>
      <section class="panel">
        <h2>Account</h2>
        <p class="hint" id="account-line" role="status">Checking…</p>
        <div class="account-actions" id="account-actions"></div>
      </section>
      <section class="panel">
        <h2>Trophies <span class="count">${trophies.length}</span></h2>
        ${trophies.length ? `<ul class="trophy-list">${trophies.map(([, t]) => `<li><span aria-hidden="true">${esc(t.emoji || '🏆')}</span>${esc(t.title)}</li>`).join('')}</ul>`
          : '<p class="hint">Win games, finish dailies and level up to earn trophies.</p>'}
      </section>
      ${rows.length ? scoreboardHTML(rows, { title: 'Top players on this device' }) : ''}
    </main>
  </div>`;
  el.onclick = async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || t.disabled) return;
    if (t.dataset.act === 'back') onBack();
    else if (t.dataset.act === 'shop') onShop?.();
    else if (t.dataset.act === 'google') {
      const r = await runGoogle(t, el.querySelector('#account-line'));
      if (r === 'linked' || r === 'switched') setTimeout(() => el.isConnected && profileScreen(el, { onBack, onShop }), 900);
    } else if (t.dataset.act === 'signout') {
      t.disabled = true;
      try { await signOutAccount(); toast('Signed out. You are playing as a guest.'); } catch { toast('No connection. Try again.'); }
      if (el.isConnected) profileScreen(el, { onBack, onShop });
    }
  };
  const ownAccount = () => {
    const line = el.querySelector('#account-line');
    const acts = el.querySelector('#account-actions');
    if (!line) return;
    const a = getAccount();
    if (!a.uid) {
      line.textContent = 'Offline: progress is kept on this device and syncs when you are back online.';
      acts.innerHTML = '';
    } else if (!a.guest) {
      line.innerHTML = `Signed in with Google as <b>${esc(a.name || a.email || 'you')}</b>. Your level, coins, items and club are saved to your Baniantree account${a.syncing ? ' (saving…)' : ''}.`;
      acts.innerHTML = '<button type="button" class="btn btn-small" data-act="signout">Sign out</button>';
    } else {
      line.innerHTML = 'Playing as a guest. Progress is kept on this device. Sign in with Google to keep it on every device; nothing is lost.';
      acts.innerHTML = googleButton('Sign in with Google');
    }
  };
  btAccount().then(async (a) => {
    const line = el.querySelector('#account-line');
    if (!line) return;
    // On BOOST's own site and in the apps: guest or Google (src/account.js).
    if (!a?.embedded) {
      if (!loginChoice()) { line.textContent = 'Playing as a guest on this device.'; el.querySelector('#account-actions').innerHTML = googleButton('Sign in with Google'); return; }
      await startAccount();
      if (el.isConnected) ownAccount();
      return;
    }
    // Inside the games site, its account keeps the progress.
    const name = a.player?.name || a.player?.displayName || '';
    line.innerHTML = `${name ? `Signed in as <b>${esc(name)}</b>. ` : ''}Your trophies, best score and progress are saved to your Baniantree account.`;
  });
}
