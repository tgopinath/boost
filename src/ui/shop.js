// Wallet and shop: your coins, how to earn more, and cosmetics to buy and wear.
// Coins only come from play. No real money, no ads.

import { SLOTS, itemsFor, getItem, DEFAULTS } from '../cosmetics.js';
import {
  getProgress, onProgress, levelFor, coinBalance, isOwned, getEquipped, buyItem, equipItem, COINS, dailyCoinsFor,
} from '../progress.js';
import { esc } from '../util.js';
import { toast, coinIcon } from './extras.js';

/** Puts the worn card back, table and frame on <body> as classes, and keeps them in step. */
export function initCosmetics() {
  const apply = () => {
    const eq = getEquipped();
    const b = document.body;
    for (const c of [...b.classList]) if (/^(back|table|frame)-/.test(c)) b.classList.remove(c);
    for (const slot of Object.keys(DEFAULTS)) b.classList.add(eq[slot] || DEFAULTS[slot]);
  };
  apply();
  onProgress(apply);
}

function previewHTML(it) {
  if (it.slot === 'back') return `<span class="shop-prev prev-back"><span class="card-back ${it.id}"></span><span class="card-back ${it.id}"></span></span>`;
  if (it.slot === 'table') return `<span class="shop-prev prev-table"><span class="felt-swatch ${it.id}"></span></span>`;
  return `<span class="shop-prev prev-frame"><span class="frame-badge my-frame ${it.id}">${levelFor(getProgress().xp)}</span></span>`;
}

function itemHTML(it, eq, balance) {
  const owned = isOwned(it.id);
  const worn = eq[it.slot] === it.id;
  const short = !owned && balance < it.price;
  const label = worn ? 'Wearing' : owned ? 'Use' : `${coinIcon('sm')}${it.price}`;
  const aria = worn ? `${it.name}, in use` : owned ? `Use ${it.name}` : `Buy ${it.name} for ${it.price} coins${short ? `, you need ${it.price - balance} more` : ''}`;
  return `<li class="shop-item ${worn ? 'is-worn' : ''} ${owned ? 'is-owned' : ''} ${short ? 'is-short' : ''}">
    <button type="button" class="shop-btn" data-item="${it.id}" aria-label="${esc(aria)}" ${worn ? 'aria-pressed="true"' : ''}>
      ${previewHTML(it)}
      <span class="shop-name">${esc(it.name)}</span>
      <span class="shop-tag">${label}</span>
    </button>
  </li>`;
}

export function shopScreen(el, { onBack }) {
  const render = () => {
    const balance = coinBalance();
    const eq = getEquipped();
    const p = getProgress();
    const owned = p.wallet.owned.length;
    const scrollY = window.scrollY;
    el.innerHTML = `
    <div class="screen shop">
      <header class="bar"><button class="icon-btn" data-act="back" aria-label="Back">‹</button><h1>Shop</h1>
        <span class="coin-chip static" aria-label="${balance} coins">${coinIcon()}<b>${balance}</b></span></header>
      <main class="scroll">
        <section class="panel wallet">
          <div class="wallet-head">
            <span class="wallet-coin" aria-hidden="true">${coinIcon('xl')}</span>
            <div class="wallet-text">
              <h2><b id="wallet-balance">${balance}</b> coins</h2>
              <p class="hint">${p.wallet.earned} earned · ${p.wallet.spent} spent · ${owned} item${owned === 1 ? '' : 's'} bought</p>
            </div>
          </div>
          <ul class="earn-list" aria-label="How to earn coins">
            <li><b>+${COINS.played}</b><span>every game</span></li>
            <li><b>+${COINS.win}</b><span>BOOST win</span></li>
            <li><b>+${dailyCoinsFor(1)}–${dailyCoinsFor(7)}</b><span>daily bonus</span></li>
            <li><b>+${COINS.levelUp * 2}</b><span>level up (more each level)</span></li>
            <li><b>+${COINS.dailyDone + COINS.dailyWin}</b><span>daily challenge win</span></li>
            <li><b>+${COINS.matchWin}</b><span>match or series</span></li>
          </ul>
          <p class="hint">Coins only come from playing. There's nothing to buy with real money.</p>
        </section>
        ${SLOTS.map((s) => `
        <section class="panel" aria-labelledby="slot-${s.id}">
          <div class="panel-head"><h2 id="slot-${s.id}">${esc(s.label)}</h2><span class="hint">${esc(getItem(eq[s.id])?.name || '')}</span></div>
          <p class="hint">${esc(s.blurb)}</p>
          <ul class="shop-grid">${itemsFor(s.id).map((it) => itemHTML(it, eq, balance)).join('')}</ul>
        </section>`).join('')}
      </main>
    </div>`;
    window.scrollTo(0, scrollY);
  };
  render();
  el.onclick = (e) => {
    if (e.target.closest('[data-act="back"]')) return onBack();
    const id = e.target.closest('[data-item]')?.dataset.item;
    if (!id) return;
    const it = getItem(id);
    if (isOwned(id)) {
      if (equipItem(id)) { render(); toast(`<b>${esc(it.name)}</b> is on`); }
      return;
    }
    const r = buyItem(id);
    if (r.ok) toast(`<b>${esc(it.name)}</b> bought and in use · ${r.balance} coins left`);
    else if (r.reason === 'short') toast(`You need <b>${it.price - r.balance} more coins</b> for ${esc(it.name)}. Play a game to earn some.`);
    render();
  };
}
