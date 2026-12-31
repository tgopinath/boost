// Gifts: a free daily gift (25 coins or a starter cosmetic) for club-mates and friends you
// played online. Nothing comes out of your own wallet and no real money is involved.
// The inbox lists gifts for you; claim each one (optionally with a thank-you reaction).

import {
  GIFT_COINS, GIFT_ITEMS, GIFTS_PER_DAY, GIFT_EXPIRY_DAYS, REACTIONS, sendGift, giftInbox, claimGift, listFriends,
  giftsSentToday, giftThanks, socialMessage, dayNo,
} from '../social.js';
import { startAccount, getAccount } from '../account.js';
import { getItem } from '../cosmetics.js';
import { coinBalance, onProgress } from '../progress.js';
import { esc, initial } from '../util.js';
import { openModal } from './modal.js';
import { toast, coinIcon } from './extras.js';
import { load } from '../storage.js';

const myName = () => (load('onlineName', '') || (getAccount().name || '').split(' ')[0] || 'Player').trim().slice(0, 16);

/** A small picture of a gift: a coin stack or the cosmetic's swatch. */
export function giftArt(g) {
  if (g.kind === 'item' && getItem(g.item)) {
    const it = getItem(g.item);
    const inner = it.slot === 'back' ? `<span class="card-back ${it.id}"></span>`
      : it.slot === 'table' ? `<span class="felt-swatch ${it.id}"></span>`
        : `<span class="frame-badge my-frame ${it.id}">★</span>`;
    return `<span class="gift-art art-${it.slot}" aria-hidden="true">${inner}</span>`;
  }
  return `<span class="gift-art art-coins" aria-hidden="true">${coinIcon('xl')}</span>`;
}
export const giftLabel = (g) => (g.kind === 'item' && getItem(g.item) ? getItem(g.item).name : `${g.amount || GIFT_COINS} coins`);

/** The "what to send" sheet. Calls onSent() after a gift goes out. */
export function giftPicker({ to, toName, via, club, onSent }) {
  const options = [{ kind: 'coins' }, ...GIFT_ITEMS.map((item) => ({ kind: 'item', item }))];
  openModal({
    title: `A gift for ${toName}`,
    body: `<p class="hint">Free, once a day per person, up to ${GIFTS_PER_DAY} a day. It doesn't cost you anything.</p>
      <div class="gift-grid" role="radiogroup" aria-label="Pick a gift">
        ${options.map((o, i) => `<button type="button" role="radio" class="gift-opt" data-i="${i}" aria-checked="${i === 0}">
          ${giftArt(o)}<span>${esc(giftLabel(o))}</span></button>`).join('')}
      </div>
      <p class="error" id="gift-err" role="alert" hidden></p>`,
    actions: '<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-act="send-gift">Send gift 🎁</button>',
    onMount: (m, close) => {
      let pick = 0;
      m.addEventListener('click', async (e) => {
        const opt = e.target.closest('[data-i]');
        if (opt) {
          pick = Number(opt.dataset.i);
          m.querySelectorAll('[data-i]').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.i) === pick)));
          return;
        }
        const send = e.target.closest('[data-act="send-gift"]');
        if (!send || send.disabled) return;
        send.disabled = true; send.textContent = 'Sending…';
        try {
          await sendGift({ to, via, club, gift: options[pick], myName: myName() });
          close();
          toast(`<b>Gift sent to ${esc(toName)}!</b> ${esc(giftLabel(options[pick]))}`);
          onSent?.();
        } catch (ex) {
          const err = m.querySelector('#gift-err');
          err.textContent = socialMessage(ex); err.hidden = false;
          send.disabled = false; send.textContent = 'Send gift 🎁';
        }
      });
    },
  });
}

const ago = (day) => { const n = dayNo() - day; return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };

export function giftsScreen(el, { onBack, onClubs }) {
  let inbox = null;
  let friends = null;
  let sent = { to: new Set(), left: GIFTS_PER_DAY };
  let thanks = [];
  let err = '';
  const off = onProgress(() => { const b = el.querySelector('#gift-balance'); if (b) b.textContent = coinBalance(); });

  const render = () => {
    if (!el.isConnected) { off(); return; }
    el.innerHTML = `
    <div class="screen gifts">
      <header class="bar"><button class="icon-btn" data-act="back" aria-label="Back">‹</button><h1>Gifts</h1>
        <span class="coin-chip static" aria-label="coins">${coinIcon()}<b id="gift-balance">${coinBalance()}</b></span></header>
      <main class="scroll">
        ${err ? `<p class="error" role="alert">${esc(err)}</p>` : ''}
        <section class="panel" aria-labelledby="inbox-h">
          <div class="panel-head"><h2 id="inbox-h">Inbox ${inbox?.length ? `<span class="count">${inbox.length}</span>` : ''}</h2></div>
          ${inbox === null ? '<p class="hint">Loading…</p>' : !inbox.length
            ? `<p class="hint">No gifts waiting. Gifts from club-mates and friends show up here for ${GIFT_EXPIRY_DAYS} days.</p>`
            : `<ul class="gift-list">${inbox.map((g) => `<li class="gift-row" data-id="${esc(g.id)}">
              ${giftArt(g)}
              <span class="gift-text"><b>${esc(giftLabel(g))}</b><small>from ${esc(g.fromName)} · ${g.via === 'club' ? 'club-mate' : 'friend'} · ${ago(g.day)}</small></span>
              <button type="button" class="btn btn-primary btn-small" data-claim="${esc(g.id)}">Claim</button>
            </li>`).join('')}</ul>`}
        </section>
        ${thanks.length ? `<section class="panel"><h2>Thank-yous</h2><ul class="thanks-list">${thanks.map((t) =>
          `<li><span class="thanks-emoji" aria-hidden="true">${esc(t.thanks)}</span>for your ${esc(giftLabel(t))}</li>`).join('')}</ul></section>` : ''}
        <section class="panel" aria-labelledby="friends-h">
          <div class="panel-head"><h2 id="friends-h">Friends you played</h2><span class="hint">${sent.left} of ${GIFTS_PER_DAY} left today</span></div>
          ${friends === null ? '<p class="hint">Loading…</p>' : !friends.length
            ? '<p class="hint">Finish an online game and the people you played show up here. Send them a free gift once a day.</p>'
            : `<ul class="member-list">${friends.map((f) => {
              const done = sent.to.has(f.uid);
              return `<li class="member-row"><span class="lb-av" aria-hidden="true">${esc(initial(f.name))}</span>
                <span class="member-name">${esc(f.name)}</span>
                <button type="button" class="btn btn-small" data-gift="${esc(f.uid)}" data-name="${esc(f.name)}" ${done || sent.left <= 0 ? 'disabled' : ''}>${done ? 'Sent ✓' : '🎁 Gift'}</button></li>`;
            }).join('')}</ul>`}
        </section>
        <button type="button" class="btn btn-ghost block" data-act="clubs">👥 Your club</button>
      </main>
    </div>`;
  };

  const loadAll = async () => {
    const a = await startAccount();
    if (!a) { err = "You're offline. Gifts need a connection."; inbox = []; friends = []; render(); return; }
    err = '';
    const [i, f, s, t] = await Promise.allSettled([giftInbox(), listFriends(), giftsSentToday(), giftThanks()]);
    inbox = i.status === 'fulfilled' ? i.value : [];
    friends = f.status === 'fulfilled' ? f.value : [];
    if (s.status === 'fulfilled') sent = s.value;
    thanks = t.status === 'fulfilled' ? t.value : [];
    if (i.status === 'rejected') err = socialMessage(i.reason);
    render();
  };

  el.onclick = (e) => {
    const t = e.target.closest('[data-act],[data-claim],[data-gift]');
    if (!t || t.disabled) return;
    if (t.dataset.act === 'back') { off(); onBack(); }
    else if (t.dataset.act === 'clubs') { off(); onClubs(); }
    else if (t.dataset.gift) {
      giftPicker({
        to: t.dataset.gift, toName: t.dataset.name, via: 'friend',
        onSent: () => { sent.to.add(t.dataset.gift); sent.left = Math.max(0, sent.left - 1); render(); },
      });
    } else if (t.dataset.claim) {
      const g = inbox.find((x) => x.id === t.dataset.claim);
      if (g) claimSheet(g, () => { inbox = inbox.filter((x) => x.id !== g.id); render(); });
    }
  };
  render();
  loadAll();
}

/** Claim, with an optional fixed thank-you reaction. */
function claimSheet(g, done) {
  openModal({
    title: `${giftLabel(g)} from ${g.fromName}`,
    body: `<div class="claim-art">${giftArt(g)}</div>
      <p class="hint center">Say thanks with a reaction (optional):</p>
      <div class="react-row center" role="radiogroup" aria-label="Thank-you reaction">
        ${REACTIONS.map((r) => `<button type="button" role="radio" class="react-btn" data-thanks="${r}" aria-checked="false" aria-label="Thanks ${r}">${r}</button>`).join('')}
      </div>
      <p class="error" id="claim-err" role="alert" hidden></p>`,
    actions: '<button class="btn btn-primary block" data-act="do-claim">Claim gift</button>',
    onMount: (m, close) => {
      let thanks = '';
      m.addEventListener('click', async (e) => {
        const r = e.target.closest('[data-thanks]');
        if (r) {
          thanks = thanks === r.dataset.thanks ? '' : r.dataset.thanks;
          m.querySelectorAll('[data-thanks]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.thanks === thanks)));
          return;
        }
        const go = e.target.closest('[data-act="do-claim"]');
        if (!go || go.disabled) return;
        go.disabled = true; go.textContent = 'Claiming…';
        try {
          const got = await claimGift(g, thanks);
          close();
          done();
          toast(got?.item ? `<b>${esc(getItem(got.item).name)}</b> is yours! Wear it from the shop.`
            : `<b>+${got?.coins || 0} coins</b>${g.kind === 'item' ? ' (you already had that item)' : ''}`);
        } catch (ex) {
          const err = m.querySelector('#claim-err');
          err.textContent = socialMessage(ex); err.hidden = false;
          go.disabled = false; go.textContent = 'Claim gift';
        }
      });
    },
  });
}
