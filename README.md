# BOOST

A party card game you play on a phone. Everyone holds four cards and passes one to the left each round. The first player to hold all four cards of one matching group taps **BOOST** and wins.

Plain HTML, CSS and ES modules. No build step. It works offline after the first visit (`sw.js`), so bots and pass-and-play need no connection.

```bash
python3 -m http.server 5317
```

## Checks

```bash
npx eslint@9 .                      # lint (eslint.config.mjs has no imports, nothing to install)
node --test 'tests/*.test.mjs'      # engine, rules, tournaments, XP, coins and shop, daily challenge, room host
node tools/e2e.mjs                  # headless Chrome: bots, house rules, teams, series, knockout, daily, mock online rooms
```

`tools/e2e.mjs` needs the server above running, Google Chrome and `playwright-core` (install it anywhere and point `NODE_PATH` at it).

## House rules

The host taps **House rules → Change** in room setup. Everything defaults to the classic game. Online, the rules go to every phone in the room doc.

| Rule | Choices |
|---|---|
| Mode | Everyone · 2v2 teams (4 players) · First to 2 · First to 3 · Knockout |
| Hand size | 3, 4 or 5 cards. Each group then has that many cards too |
| Target score | Off, 50, 100, 200. The first player or team to reach it wins the match |
| Turn clock | Level default, off, 20 s, 10 s |
| Game length | Level default, short (×0.6), long (×1.5) |
| Special cards | Off (default) or on |

All of it lives in `src/engine/rules.js`; the settings screen is `src/ui/rules-screen.js`.

### Special cards

About half the table starts with one in an **action slot** next to the hand. It never counts toward a BOOST. Tap it before you pass to use it; after use it moves to the next free slot on your left. Everyone can see who holds one.

- 🔀 **Swap**: instead of passing, trade your picked card for a random card from the player on your left.
- ⏭️ **Skip**: sit out one pass. You keep your cards and the others pass around you.
- ❄️ **Freeze**: pass as usual, and the player on your left can't call BOOST next round.

Players who Swap or Skip leave the passing ring for that round, so cards always move as a clean circle (`BoostGame.pass()` in `src/engine/game.js`). Online, the card rides inside the existing `pick` field as `act:<id>:<cardId>`, so the Firestore rules needed no change.

### 2v2 teams

Four players. Seats 1 + 3 (☀️ Sun) play against seats 2 + 4 (🌙 Moon), so partners sit opposite. A BOOST by either partner scores for the team; points are kept under a team key.

### Tournaments

- **Series**: everyone plays every game; the first to win 2 (or 3) games takes it. Draws don't count.
- **Knockout**: a bracket of one-on-one games for up to 8 players, with byes. Bot-against-bot matches play out instantly. Online, the two players of each match are dealt in and everyone else in the room watches the bracket and the live match.

The bracket logic is `src/engine/tournament.js` (no nested arrays, so it fits in a Firestore doc).

## Daily challenge, XP and levels

- **Daily challenge** (home screen): you against three bots. The deck, the deal, the category and a twist (special cards, 3- or 5-card hands, a 10 s clock…) come from the UTC date, so it's the same for everyone that day (`src/daily.js`, seeded by `src/engine/rng.js`). Your best result of the day is kept, and you can share it.
- **XP and levels** (`src/progress.js`): 10 XP a game, 30 + half your points for a BOOST, more for a match, a series or a knockout, and for the daily. Level *L* needs 50·*L*·(*L*−1) XP.
- **Daily login bonus**: 20 XP on day one, +10 a day up to 80 XP for a 7-day streak.
- **Profile** (tap the level chip): level, streaks, trophies, the top players on this device and your account status.

Progress is kept on the device. There are no ads.

## Coins and the shop

Coins are earned in play and spent on looks. There's no real money anywhere (`src/progress.js` keeps the wallet, `src/cosmetics.js` the catalog, `src/ui/shop.js` the screen).

| Earn | Coins |
|---|---|
| Any game played | 8 (+3 for a draw) |
| BOOST win | +20 |
| Match to a target score, or a series | +25 |
| Tournament champion | +50 |
| Daily login bonus | 10 on day one, +5 a day, 40 from a 7-day streak |
| Daily challenge | 10 for the first finish, +30 for the first win |
| Level up | 20 × the new level (level 2 pays 40, level 5 pays 100) |

The shop (tap the coin chip on home, the Shop button on a result or on the profile) sells card backs, table felts and avatar frames at 50, 120, 200, 350 and 500 coins. Each slot has a free default. A new player has 54 coins after the login bonus and three games with one win (the coins test checks this), so the first buy comes early; the 500-coin pieces take a few weeks of casual play. What you wear is set as classes on `<body>` (`back-*`, `table-*`, `frame-*`), so the table, previews and your level badge pick it up through CSS variables.

The wallet is `{ earned, spent, owned, equip }` inside the progress save. The balance is `earned − spent` and never goes below 0. Copies merge by max on `earned` and `spent`, owned items are joined and `spent` is at least what they cost, so a purchase on one device is never refunded by an older copy.

## Baniantree account

`index.html` loads the Baniantree SDK (`games.baniantreee.com/sdk/baniantree.js`). Inside the games site, `src/baniantree.js` awards trophies (first BOOST, Hard, lightning, big table, ten BOOSTs, party, online, host, online win, team win, match win, series win, champion, daily win, daily streak, 7-day streak, level 5/10/20), posts your total BOOST points as your best score, and saves counters plus XP, streaks, daily results, coins and bought items to the account (merged by max on load). Played on its own, it keeps them in this browser as a guest.

### Global leaderboards

Home → **Leaderboards** (`src/ui/ranks.js`) shows two shared Baniantree boards: **BOOST wins** (games won against bots and online, all time) and **Daily challenge** (fewest rounds to win today's deal; the day follows the challenge's UTC date). `src/baniantree.js` posts them through the SDK's `submitScore`: inside the games site to the player's Baniantree account, on its own as a guest from this browser. Firestore rules (in the games site repo) cap each board and only let a player raise their own entry. Offline, the screen shows this device's best and a friendly note; the win count is posted again the next time the game opens online. The daily result screen links to today's board.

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

Each matching group makes exactly **4 cards** (or the hand size set in house rules). If a group has fewer than four items, the items repeat, each with a new style and theme. N players get N groups, so 4 × N cards, dealt randomly, four each. The deal is redone if anyone starts with a BOOST.

## Difficulty, rounds and points

The host picks **Easy**, **Medium** or **Hard** in room setup. All three levels are defined in `src/engine/difficulty.js`.

| | Easy | Medium | Hard |
|---|---|---|---|
| Bots | slow, often pass a random card | fair | quick, rarely slip |
| Help | the card to pass glows, plus the match meter | match meter | no meter, BOOST doesn't glow |
| Turn clock | none | none | 12 s on one device, 15 s online. When it runs out, a random card is passed |
| Rounds (N players) | 10 + 4N | 8 + 3N | 6 + 2N |
| BOOST points | 10 + rounds left | 20 + rounds left | 30 + rounds left |

Nobody passes in the last round. If no one calls BOOST in it, the game is a draw. Points are kept per player name on the device, and per person for the life of an online room.

The middle of the table always shows who your card goes to and how many rounds are left.

## Where things live

- `src/cards/registry.js` holds the two extension points: `registerFormat()` and `registerCategory()`
- `src/cards/formats.js` holds the built-in formats and their 4 styles each (illustrated, sticker, poster, glow / full photo, polaroid, round, tilt / bold, outline, stamp, neon / patterns)
- `src/cards/packs.js` holds the built-in categories: animals, birds, fruits, vegetables, vehicles, countries and flags, characters, objects, emojis and symbols, words, numbers and letters, patterns, player names, custom names
- `src/engine/deck.js` builds the group pool, mixes sources round-robin, and generates the 4 × N cards
- `src/engine/game.js` holds the rules (`canBoost`, simultaneous pass to the left, special cards, `declare`). It doesn't know about content.
- `src/engine/bots.js` holds bot play and reaction times, and when bots use special cards
- `src/engine/rules.js`, `specials.js`, `tournament.js`, `rng.js` hold house rules, special cards, series and brackets, and seeded randomness
- `src/progress.js` and `src/daily.js` hold XP, levels, coins, the login bonus and the daily challenge; `src/cosmetics.js` and `src/ui/shop.js` hold the shop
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
