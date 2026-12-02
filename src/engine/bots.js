import { groupCounts } from './game.js';

/** How long a bot takes to notice it has BOOST, in ms [min, max]. */
export const REACTION = { relaxed: [2600, 4200], normal: [1500, 2600], fast: [800, 1400] };

/** Keep the group you hold most of; pass a card from the group you hold least of. */
export function botPick(player, rng = Math.random, speed = 'normal', round = 1) {
  const hand = player.hand;
  const randomCard = () => hand[Math.floor(rng() * hand.length)].id;
  if (speed === 'relaxed' && rng() < 0.25) return randomCard();

  const counts = groupCounts(hand);
  const max = Math.max(...counts.values());
  const best = [...counts.keys()].filter((g) => counts.get(g) === max);
  // Late in long games, sometimes change plan so the table can't stall.
  const restless = round > 25 && rng() < 0.15;
  const target = !restless && best.includes(player.target) ? player.target : best[Math.floor(rng() * best.length)];
  player.target = target;

  const spare = hand.filter((c) => c.matchingGroupId !== target);
  if (!spare.length) return randomCard();
  const fewest = Math.min(...spare.map((c) => counts.get(c.matchingGroupId)));
  const choices = spare.filter((c) => counts.get(c.matchingGroupId) === fewest);
  return choices[Math.floor(rng() * choices.length)].id;
}
