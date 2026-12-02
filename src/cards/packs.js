// Built-in categories. Every entry is just data; to add a category, call
// registerCategory() with a list of matching groups (or a function of room context).

import { registerCategory } from './registry.js';
import { PATTERNS } from './patterns.js';
import { slug } from '../util.js';

const emojiGroups = (cat, list) =>
  list.map(([title, emoji, description = '']) => ({
    id: `${cat}:${slug(title)}`, title, description, items: [{ kind: 'emoji', value: emoji }],
  }));

const textGroups = (cat, list) =>
  list.map((t) => ({ id: `${cat}:${slug(t)}`, title: t, items: [{ kind: 'text', value: t }] }));

registerCategory({
  id: 'animals', label: 'Animals', icon: '🦁',
  groups: emojiGroups('animals', [
    ['Lion', '🦁'], ['Tiger', '🐯'], ['Elephant', '🐘'], ['Panda', '🐼'], ['Monkey', '🐵'],
    ['Fox', '🦊'], ['Bear', '🐻'], ['Koala', '🐨'], ['Giraffe', '🦒'], ['Zebra', '🦓'],
    ['Rabbit', '🐰'], ['Frog', '🐸'], ['Octopus', '🐙'], ['Turtle', '🐢'],
  ]),
});

registerCategory({
  id: 'birds', label: 'Birds', icon: '🦜',
  groups: emojiGroups('birds', [
    ['Eagle', '🦅'], ['Owl', '🦉'], ['Parrot', '🦜'], ['Penguin', '🐧'], ['Flamingo', '🦩'],
    ['Peacock', '🦚'], ['Duck', '🦆'], ['Swan', '🦢'], ['Rooster', '🐓'], ['Dove', '🕊️'],
  ]),
});

registerCategory({
  id: 'fruits', label: 'Fruits', icon: '🍓',
  groups: emojiGroups('fruits', [
    ['Apple', '🍎'], ['Banana', '🍌'], ['Mango', '🥭'], ['Grapes', '🍇'], ['Watermelon', '🍉'],
    ['Pineapple', '🍍'], ['Strawberry', '🍓'], ['Cherry', '🍒'], ['Orange', '🍊'], ['Kiwi', '🥝'],
    ['Lemon', '🍋'], ['Peach', '🍑'],
  ]),
});

registerCategory({
  id: 'vegetables', label: 'Vegetables', icon: '🥕',
  groups: emojiGroups('vegetables', [
    ['Carrot', '🥕'], ['Broccoli', '🥦'], ['Corn', '🌽'], ['Eggplant', '🍆'], ['Tomato', '🍅'],
    ['Potato', '🥔'], ['Chilli', '🌶️'], ['Cucumber', '🥒'], ['Onion', '🧅'], ['Garlic', '🧄'],
  ]),
});

registerCategory({
  id: 'vehicles', label: 'Vehicles', icon: '🚗',
  groups: emojiGroups('vehicles', [
    ['Car', '🚗'], ['Bus', '🚌'], ['Bicycle', '🚲'], ['Train', '🚆'], ['Plane', '✈️'],
    ['Rocket', '🚀'], ['Ship', '🚢'], ['Scooter', '🛵'], ['Tractor', '🚜'], ['Helicopter', '🚁'],
    ['Taxi', '🚕'], ['Fire truck', '🚒'],
  ]),
});

registerCategory({
  id: 'countries', label: 'Countries & flags', icon: '🌍',
  groups: emojiGroups('countries', [
    ['India', '🇮🇳'], ['Japan', '🇯🇵'], ['Brazil', '🇧🇷'], ['France', '🇫🇷'], ['Canada', '🇨🇦'],
    ['Kenya', '🇰🇪'], ['Italy', '🇮🇹'], ['Mexico', '🇲🇽'], ['Germany', '🇩🇪'], ['Australia', '🇦🇺'],
    ['Sri Lanka', '🇱🇰'], ['South Korea', '🇰🇷'],
  ]),
});

registerCategory({
  id: 'characters', label: 'Characters', icon: '🧙',
  hint: 'Illustrated fantasy characters',
  groups: emojiGroups('characters', [
    ['Robot', '🤖'], ['Alien', '👽'], ['Ghost', '👻'], ['Wizard', '🧙'], ['Vampire', '🧛'],
    ['Genie', '🧞'], ['Unicorn', '🦄'], ['Dragon', '🐉'], ['Mermaid', '🧜'], ['Ninja', '🥷'],
    ['Fairy', '🧚'], ['Superhero', '🦸'],
  ]),
});

registerCategory({
  id: 'objects', label: 'Objects', icon: '💡',
  groups: emojiGroups('objects', [
    ['Umbrella', '☂️'], ['Lamp', '💡'], ['Key', '🔑'], ['Clock', '⏰'], ['Camera', '📷'],
    ['Books', '📚'], ['Scissors', '✂️'], ['Guitar', '🎸'], ['Balloon', '🎈'], ['Glasses', '👓'],
    ['Teapot', '🫖'], ['Kite', '🪁'],
  ]),
});

registerCategory({
  id: 'symbols', label: 'Emojis & symbols', icon: '✨',
  groups: emojiGroups('symbols', [
    ['Heart', '❤️'], ['Star', '⭐'], ['Fire', '🔥'], ['Lightning', '⚡'], ['Rainbow', '🌈'],
    ['Music', '🎵'], ['Sparkles', '✨'], ['Moon', '🌙'], ['Sun', '☀️'], ['Snowflake', '❄️'],
    ['Laughing', '😂'], ['Party', '🥳'],
  ]),
});

registerCategory({
  id: 'words', label: 'Text & words', icon: '🔤',
  groups: textGroups('words', [
    'SUNSHINE', 'PIZZA', 'DANCE', 'JUMP', 'MAGIC', 'OCEAN', 'RIDDLE', 'ZOOM', 'GIGGLE', 'THUNDER',
  ]),
});

registerCategory({
  id: 'glyphs', label: 'Numbers & letters', icon: '🔢',
  groups: textGroups('glyphs', ['7', '3', '9', 'A', 'K', 'Z', 'Q', '42', 'X', '5']),
});

registerCategory({
  id: 'patterns', label: 'Abstract patterns', icon: '🌀',
  groups: Object.entries(PATTERNS).map(([key, p]) => ({
    id: `patterns:${key}`, title: p.label, items: [{ kind: 'pattern', value: key }],
  })),
});

// Dynamic categories built from room data.
registerCategory({
  id: 'players', label: 'Player names', icon: '🧑',
  hint: 'One group per player in this room',
  groups: (ctx) => (ctx.playerNames || []).map((n) => ({
    id: `players:${slug(n)}`, title: n, items: [{ kind: 'text', value: n }],
  })),
});

export function parseNames(s) {
  const seen = new Set();
  return String(s || '').split(/[,\n]/).map((x) => x.trim()).filter((x) => {
    const k = x.toLowerCase();
    if (!x || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 40);
}

registerCategory({
  id: 'names', label: 'Custom names', icon: '✍️',
  hint: 'Type the names you want on the cards',
  groups: (ctx) => parseNames(ctx.customNames).map((n) => ({
    id: `names:${slug(n)}`, title: n, items: [{ kind: 'text', value: n.slice(0, 24) }],
  })),
});
