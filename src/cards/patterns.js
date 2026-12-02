// Abstract pattern art, drawn as inline SVG. Colours come from the card's theme
// (CSS variables), so the same pattern looks different on each of its four cards.

const wrap = (inner) =>
  `<svg class="art-pattern" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">` +
  `<rect width="100" height="100" fill="var(--c2)"/>${inner}</svg>`;

function lattice(step, fn) {
  let s = '';
  for (let y = 0; y <= 100; y += step) for (let x = 0; x <= 100; x += step) s += fn(x, y);
  return s;
}

const rows = (step, fn) => Array.from({ length: Math.ceil(110 / step) + 1 }, (_, i) => fn(i * step - 5)).join('');

export const PATTERNS = {
  stripes: {
    label: 'Stripes',
    svg: wrap(
      `<g transform="rotate(35 50 50)">${Array.from({ length: 14 }, (_, i) =>
        `<rect x="${i * 16 - 62}" y="-40" width="7" height="180" fill="var(--c1)"/>`).join('')}</g>`
    ),
  },
  dots: {
    label: 'Dots',
    svg: wrap(lattice(16, (x, y) => `<circle cx="${x}" cy="${y}" r="5" fill="var(--c1)"/>`)),
  },
  waves: {
    label: 'Waves',
    svg: wrap(rows(14, (y) =>
      `<path d="M-10 ${y} Q 2.5 ${y - 8} 15 ${y} T 40 ${y} T 65 ${y} T 90 ${y} T 115 ${y}" stroke="var(--c1)" stroke-width="4" fill="none" stroke-linecap="round"/>`)),
  },
  checks: {
    label: 'Checks',
    svg: wrap(lattice(20, (x, y) => ((x + y) / 20) % 2 === 0
      ? `<rect x="${x}" y="${y}" width="20" height="20" fill="var(--c1)"/>` : '')),
  },
  zigzag: {
    label: 'Zigzag',
    svg: wrap(rows(16, (y) => {
      const pts = Array.from({ length: 13 }, (_, i) => `${i * 10 - 10},${y + (i % 2 ? 7 : -7)}`).join(' ');
      return `<polyline points="${pts}" stroke="var(--c1)" stroke-width="4" fill="none" stroke-linejoin="round"/>`;
    })),
  },
  rings: {
    label: 'Rings',
    svg: wrap(Array.from({ length: 8 }, (_, i) =>
      `<circle cx="50" cy="50" r="${6 + i * 10}" stroke="var(--c1)" stroke-width="4" fill="none"/>`).join('')),
  },
  triangles: {
    label: 'Triangles',
    svg: wrap(lattice(20, (x, y) =>
      `<polygon points="${x},${y + 16} ${x + 8},${y + 2} ${x + 16},${y + 16}" fill="var(--c1)"/>`)),
  },
  plus: {
    label: 'Crosses',
    svg: wrap(lattice(18, (x, y) =>
      `<path d="M${x - 5} ${y}h10M${x} ${y - 5}v10" stroke="var(--c1)" stroke-width="3.5" stroke-linecap="round"/>`)),
  },
};
