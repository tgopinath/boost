// Registration order: formats first, then categories, then the app.
import './cards/formats.js';
import './cards/packs.js';
import { boot } from './app.js';
import { initBaniantree } from './baniantree.js';
import { initCosmetics } from './ui/shop.js';

// A picture link that fails to load shows a placeholder instead of a broken-image icon.
document.addEventListener('error', (e) => {
  if (e.target instanceof HTMLImageElement && e.target.classList.contains('art-img')) {
    e.target.closest('.card')?.classList.add('img-broken');
  }
}, true);

initCosmetics();
boot(document.getElementById('app'));
initBaniantree();

// Offline play: cache the app so bots and pass-and-play work without a connection.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
