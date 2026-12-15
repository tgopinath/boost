import { groupCounts, bestSet } from './game.js';

/**
 * Keep the group you hold most of; pass a card from the group you hold least of.
 * slip is the chance of passing a random card instead (easier bots slip more).
 */
export function botPick(player, rng = Math.random, slip = 0, round = 1) {
  const hand = player.hand;
  const randomCard = () => hand[Math.floor(rng() * hand.length)].id;
  if (slip > 0 && rng() < slip) return randomCard();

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

/** The card a careful player would pass. Used for Easy-mode hints; keeps a stable plan. */
export function suggestPass(player) {
  const ghost = { hand: player.hand, target: player.hintTarget };
  const id = botPick(ghost, () => 0, 0, 1);
  player.hintTarget = ghost.target;
  return id;
}

/** Whether a bot plays its special card this round. Bots only look at their own hand. */
export function botUsesAction(player, game, rng = Math.random) {
  if (!player.action || game.isLastRound) return false;
  const size = player.hand.length;
  const best = bestSet(player.hand);
  if (player.action === 'swap') return rng() < (best === size - 1 ? 0.5 : 0.08);
  if (player.action === 'freeze') return rng() < (best <= size - 2 ? 0.35 : 0.15);
  if (player.action === 'skip') return best < size - 1 && rng() < 0.12;
  return false;
}

/** One bot turn: the card to pass and whether to play the special card with it. */
export function botMove(player, game, rng = Math.random, slip = 0) {
  return { cardId: botPick(player, rng, slip, game.round), useAction: botUsesAction(player, game, rng) };
}
