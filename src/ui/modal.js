import { esc } from '../util.js';

/** Bottom sheet on phones, centred dialog on wider screens. */
export function openModal({ title, body, actions = '', wide = false, onMount }) {
  const host = document.getElementById('modal-root');
  const el = document.createElement('div');
  el.className = 'modal-backdrop';
  el.innerHTML =
    `<div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">` +
    `<header class="modal-head"><h2>${esc(title)}</h2>` +
    `<button class="icon-btn" data-close aria-label="Close">✕</button></header>` +
    `<div class="modal-body">${body}</div>` +
    (actions ? `<footer class="modal-foot">${actions}</footer>` : '') +
    `</div>`;
  host.appendChild(el);
  const prevFocus = document.activeElement;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    document.removeEventListener('keydown', onKey);
    el.classList.add('is-closing');
    setTimeout(() => el.remove(), 180);
    prevFocus?.focus?.();
  }
  document.addEventListener('keydown', onKey);
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.closest('[data-close]')) close();
  });
  const modal = el.querySelector('.modal');
  onMount?.(modal, close);
  modal.querySelector('input, textarea, button:not([data-close])')?.focus({ preventScroll: true });
  return close;
}

export const HOW_TO_PLAY = `
  <ol class="rules">
    <li><b>Four of a kind.</b> Every matching group has exactly four cards. They can look different — a photo, a sticker, a word — but they belong together.</li>
    <li><b>Pass left.</b> Each round, everyone picks one card and passes it to the player on their left at the same time. You get one from your right.</li>
    <li><b>Shout BOOST.</b> When all four of your cards are from the same group, the BOOST button lights up. Tap it before anyone else does.</li>
  </ol>`;
