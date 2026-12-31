// First-run choice: Continue as guest, or Sign in with Google (the shared Baniantree account).
// Also used from the profile ("Sign in to save progress"). See src/account.js.

import { autoSignIn, continueAsGuest, signInWithGoogle, getAccount, startAccount } from '../account.js';
import { esc } from '../util.js';

/** Google's "G" mark, drawn inline so it works offline. */
export const GOOGLE_G = `<svg class="g-mark" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/>
  <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/>
  <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z"/>
  <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/>
</svg>`;

export const googleButton = (label = 'Sign in with Google', cls = '') =>
  `<button type="button" class="btn btn-google block ${cls}" data-act="google">${GOOGLE_G}<span>${esc(label)}</span></button>`;

/**
 * Runs Google sign-in from a button and reports in `msgEl`. Returns the result string
 * ('linked' | 'switched' | 'already' | 'cancel' | 'error').
 */
export async function runGoogle(btn, msgEl) {
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.querySelector('span') && (btn.querySelector('span').textContent = 'Signing in…');
  const r = await signInWithGoogle();
  if (r === 'linked' || r === 'switched' || r === 'already') startAccount(); // keep syncing after later games
  btn.disabled = false;
  btn.innerHTML = label;
  if (msgEl) {
    msgEl.classList.toggle('error', r === 'error');
    msgEl.textContent = r === 'error' ? (getAccount().error || 'Google sign-in did not finish.')
      : r === 'switched' ? 'Welcome back! Your progress from this device was added to your account.'
        : r === 'linked' ? 'Signed in. Your progress is saved to your account.' : '';
  }
  return r;
}

export function signinScreen(el, { onDone }) {
  el.innerHTML = `
  <div class="screen signin">
    <main class="center-main signin-main">
      <div class="signin-stack" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
      <h1 class="logo">BOOST</h1>
      <p class="tagline">Play as a guest, or sign in to keep your progress everywhere.</p>
      <section class="panel signin-panel" aria-label="How do you want to play?">
        ${googleButton('Sign in with Google', 'btn-lg')}
        <button type="button" class="btn btn-lg block" data-act="guest">Continue as guest</button>
        <p class="hint center" id="signin-msg" role="status" aria-live="polite"></p>
        <ul class="signin-points">
          <li><span aria-hidden="true">☁️</span>With Google, your level, coins and items follow you to any phone, the app and games.baniantreee.com.</li>
          <li><span aria-hidden="true">👥</span>Clubs and daily gifts work as a guest too.</li>
          <li><span aria-hidden="true">🔄</span>Start as a guest and sign in later from your profile. Nothing is lost.</li>
        </ul>
      </section>
    </main>
  </div>`;
  const msg = el.querySelector('#signin-msg');
  autoSignIn().then((r) => {
    if ((r === 'linked' || r === 'switched' || r === 'already') && el.isConnected) { startAccount(); onDone(); }
  });
  el.onclick = async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || t.disabled) return;
    if (t.dataset.act === 'guest') {
      t.disabled = true;
      continueAsGuest(); // signs in quietly in the background; offline play doesn't wait
      onDone();
    } else if (t.dataset.act === 'google') {
      const r = await runGoogle(t, msg);
      if (r === 'linked' || r === 'switched' || r === 'already') setTimeout(onDone, r === 'switched' ? 1200 : 400);
    }
  };
}
