// Profile: level and XP, coins, streaks, trophies, this device's leaderboard and the account line.

import { getProgress, levelProgress, dailyBonusFor, coinBalance } from '../progress.js';
import { btAccount } from '../baniantree.js';
import { load } from '../storage.js';
import { esc } from '../util.js';
import { scoreboardHTML } from './table-view.js';
import { coinIcon } from './extras.js';

const SITE = 'https://games.baniantreee.com/games/boost';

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
        <p class="hint" id="account-line">Checking…</p>
      </section>
      <section class="panel">
        <h2>Trophies <span class="count">${trophies.length}</span></h2>
        ${trophies.length ? `<ul class="trophy-list">${trophies.map(([, t]) => `<li><span aria-hidden="true">${esc(t.emoji || '🏆')}</span>${esc(t.title)}</li>`).join('')}</ul>`
          : '<p class="hint">Win games, finish dailies and level up to earn trophies.</p>'}
      </section>
      ${rows.length ? scoreboardHTML(rows, { title: 'Top players on this device' }) : ''}
    </main>
  </div>`;
  el.onclick = (e) => {
    if (e.target.closest('[data-act="back"]')) onBack();
    else if (e.target.closest('[data-act="shop"]')) onShop?.();
  };
  btAccount().then((a) => {
    const line = el.querySelector('#account-line');
    if (!line) return;
    if (a?.embedded) {
      const name = a.player?.name || a.player?.displayName || '';
      line.innerHTML = `${name ? `Signed in as <b>${esc(name)}</b>. ` : ''}Your trophies, best score and progress are saved to your Baniantree account.`;
    } else {
      line.innerHTML = `Playing as a guest. Progress is kept on this device. Play on <a href="${SITE}" target="_blank" rel="noopener">games.baniantreee.com</a> to keep it in your Baniantree account.`;
    }
  });
}
