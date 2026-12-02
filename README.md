# BOOST

A party card game you play on a phone. Everyone holds four cards and passes one to the left each round. The first player to hold all four cards of one matching group taps **BOOST** and wins.

Plain HTML, CSS and ES modules. No build step.

```bash
python3 -m http.server 5317
```

## Card system

Cards can show any content. A card is data:

| Field | Notes |
|---|---|
| `id` | Unique card id |
| `type` | Content format: `emoji`, `image`, `text`, `pattern` (extensible) |
| `title`, `description` | Label, plus optional detail |
| `imageUrl`, `emoji`, `icon`, `content` | Optional content fields, used by the format |
| `category`, `categoryLabel` | Where the group came from |
| `matchingGroupId` | **The only field the engine compares** |
| `theme`, `style` | Visual theme and per-format design variant |
| `createdAt` | ISO date |

Each matching group always makes exactly **4 cards**. If a group has fewer than four items, the items repeat, each with a new style and theme. N players get N groups, so 4 × N cards, dealt randomly, four each. The deal is redone if anyone starts with a BOOST.

## Where things live

- `src/cards/registry.js` holds the two extension points: `registerFormat()` and `registerCategory()`
- `src/cards/formats.js` holds the built-in formats and their 4 styles each (illustrated, sticker, poster, glow / full photo, polaroid, round, tilt / bold, outline, stamp, neon / patterns)
- `src/cards/packs.js` holds the built-in categories: animals, birds, fruits, vegetables, vehicles, countries and flags, characters, objects, emojis and symbols, words, numbers and letters, patterns, player names, custom names
- `src/engine/deck.js` builds the group pool, mixes sources round-robin, and generates the 4 × N cards
- `src/engine/game.js` holds the rules (`canBoost`, simultaneous pass to the left, `declare`). It doesn't know about content.
- `src/engine/bots.js` holds bot play and reaction times
- `src/ui/` holds the table (pass-and-play plus bots), the deck builder and the modals

## Adding a new kind of card

```js
import { registerFormat, registerCategory } from './src/cards/registry.js';

registerFormat({
  id: 'color',
  styles: ['a', 'b', 'c', 'd'],
  render: (card) => `<span style="background:${card.content};width:60cqw;height:60cqw;border-radius:50%"></span>`,
});

registerCategory({
  id: 'colors', label: 'Colours', icon: '🎨',
  groups: [{ id: 'colors:teal', title: 'Teal', items: [{ kind: 'color', value: '#1bb' }] }],
});
```

The engine needs no change.

## Host decks

Decks are built under **Card decks** and saved in this browser (localStorage). Each group has a name, a category (free text, so hosts can make their own categories), an optional description, and 1–4 cards made of emoji, text, an uploaded picture (resized to 420px) or an image link. An image link can point to a photo or to an AI-generated image. Nothing generates images inside the app.

## Online rooms

The host taps **Host online room**, shares the 5-letter code or invite link (`?room=CODE`), adds bots if wanted, and starts. Others tap **Join with a code**. Up to 8 seats.

- **The host's browser is the referee.** `src/online/host.js` keeps the seats, runs the same `BoostGame` engine and the bots, deals each human their hand, and accepts the first valid BOOST call. Everyone, the host included, plays through `src/ui/online.js`.
- **Hands are private.** Each player can read only their own hand. All hands are made public only after someone wins.
- **Fallbacks.** A human who doesn't pick within 45 seconds gets a pick made for them, so a dropped phone can't freeze the table. Players see "Host offline" if the host's heartbeat stops. Closing the room deletes its data.
- **Storage** is Firestore in the shared `gopinath-apps` Firebase project, with anonymous sign-in. The layout is in `src/online/rooms.js`.

### Switching it on (one time, in the Firebase console for `gopinath-apps`)

1. **Authentication → Sign-in method → Anonymous → Enable.**
2. **Firestore → Rules:** replace the rules with [`firestore.rules`](firestore.rules) and publish. That file keeps Kolam's existing `users/{uid}` rule and adds the `boostRooms` rules. If the console's current rules have anything else in them, keep it.

Until both are done, hosting shows "Online rooms are not switched on yet".

### Testing without Firebase

Open `?mock=1` in two tabs of the same browser. Rooms then go through localStorage instead of Firestore, so you can host in one tab and join from the other.
