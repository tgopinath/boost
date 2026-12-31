// Registration order: formats first, then categories, then the app.
import './cards/formats.js';
import './cards/packs.js';
import { boot } from './app.js';
import { initBaniantree } from './baniantree.js';
import { initCosmetics } from './ui/shop.js';
import { onBtWin } from './baniantree.js';
import { loginChoice, startAccount } from './account.js';
import { queueClubPoints, flushClubPoints, CLUB_POINTS } from './social.js';

// A picture link that fails to load shows a placeholder instead of a broken-image icon.
document.addEventListener('error', (e) => {
  if (e.target instanceof HTMLImageElement && e.target.classList.contains('art-img')) {
    e.target.closest('.card')?.classList.add('img-broken');
  }
}, true);

initCosmetics();
boot(document.getElementById('app'));
initBaniantree();

// Signed in before (guest or Google): reconnect quietly and sync progress. Wins add club points.
if (loginChoice()) startAccount().then((a) => { if (a) flushClubPoints(); });
onBtWin(({ online }) => queueClubPoints(online ? CLUB_POINTS.online : CLUB_POINTS.bot));

// Offline play: cache the app so bots and pass-and-play work without a connection.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
