// Built-in content formats. Each one draws the card's central art; the card frame,
// label and theme are shared (see render.js). New formats can be registered the same way.

import { registerFormat } from './registry.js';
import { PATTERNS } from './patterns.js';
import { esc, safeUrl } from '../util.js';

registerFormat({
  id: 'emoji',
  label: 'Emoji / icon',
  // illustrated burst · sticker · poster · glow
  styles: ['burst', 'sticker', 'poster', 'glow'],
  render: (c) => `<span class="art-emoji" aria-hidden="true">${esc(c.emoji)}</span>`,
});

registerFormat({
  id: 'image',
  label: 'Picture',
  // photographic full-bleed · polaroid · round crop · tilted frame
  styles: ['full', 'polaroid', 'round', 'tilt'],
  render: (c) => {
    const src = safeUrl(c.imageUrl);
    return src
      ? `<img class="art-img" src="${esc(src)}" alt="" draggable="false" loading="lazy" decoding="async">`
      : `<span class="art-emoji" aria-hidden="true">🖼️</span>`;
  },
});

registerFormat({
  id: 'text',
  label: 'Text',
  // typography-based cards
  styles: ['bold', 'outline', 'stamp', 'neon'],
  render: (c) => {
    const t = c.content || c.title;
    const longestWord = Math.max(...String(t).split(/\s+/).map((w) => [...w].length), 1);
    return `<span class="art-text" style="--len:${longestWord}">${esc(t)}</span>`;
  },
});

registerFormat({
  id: 'pattern',
  label: 'Pattern',
  styles: ['p0', 'p1', 'p2', 'p3'],
  render: (c) => (PATTERNS[c.content] || PATTERNS.dots).svg,
});
