// The « Best deals » ranking of /prop-firms (Angelo, 27/11/2026: « un coin best deals, en backend on
// calcule les ratio drawdown profit target consistency prix activation fee etc, a la fin on trouve un
// ratio et chaque fois que y a des reduc des deals on a un endroit best deals »).
// Pure (no React, no data): app/prop-firms/futures.ts feeds it the plans, scripts/best-deals.test.mjs
// checks it. The formula below is the one proposed to Angelo on 27/11/2026, awaiting his ok.
//
// One number per plan, the lower the better: what a funded account costs on average, per $1,000 of
// drawdown it gives you.
// 1. Chance to pass = drawdown ÷ (drawdown + profit target): a coin-flip trader hits the target
//    before the drawdown that often. An instant account (no target) = 100%.
// 2. Average cost to get funded = price ÷ chance to pass + activation fee.
// 3. A consistency rule adds 10% to that cost, a daily loss limit another 10%.
// 4. Score = that cost per $1,000 of drawdown.
//
// Only plans on a discount count (« chaque fois que y a des reduc »): the futures firms Angelo is
// partnered with. Perps stay out: his MyFundedPerps and Breakout contracts forbid ranking them
// (Angelo, 11/10/2026: « faut pas que je compare et que je mette en avant l'un ou l'autre, c'est
// contre mes contrats » ; 01/11/2026 : « la règle c que pour les perps »).

export const CONSISTENCY_MALUS = 0.1;
export const DAILY_LOSS_MALUS = 0.1;

/**
 * @typedef {{
 *   price: number;
 *   drawdown: number;
 *   target: number | null;
 *   activationFee?: number | null;
 *   consistency: boolean;
 *   dailyLoss: boolean;
 * }} DealIn
 */

/**
 * @param {DealIn} d
 * @returns {{ chance: number; cost: number; score: number } | null}  null: no drawdown to score on
 */
export function dealScore(d) {
  if (!(d.drawdown > 0) || !(d.price >= 0)) return null;
  const chance = d.target != null && d.target > 0 ? d.drawdown / (d.drawdown + d.target) : 1;
  const cost = d.price / chance + (d.activationFee ?? 0);
  const malus = 1 + (d.consistency ? CONSISTENCY_MALUS : 0) + (d.dailyLoss ? DAILY_LOSS_MALUS : 0);
  return { chance, cost, score: (cost * malus * 1000) / d.drawdown };
}

// First-payout stats, from the list KidMojo sent Angelo on 28/11/2026 (« Prop Firm First Payout Metrics »,
// « Use $1,000 gross payout as the standard »). Calculations for us, not shown on the page (Angelo, 28/11/2026:
// « la plupart des choses sont dans le backend hein, c des calcules qu'on a nous pas des choses qu'on montre »);
// no first payout ROI (« le ROI du 1er payout supprime »). Only what the site's data allows today: the funded
// rules the others need (buffer, minimum / maximum payout, winning days) are not stored per plan yet.
export const PAYOUT_BASE = 1000;

/**
 * Eval difficulty = profit target ÷ drawdown (null: no evaluation); net payout = $1,000 × split;
 * cost = price + activation fee.
 * @param {{ price: number; activationFee?: number | null; drawdown: number; target: number | null; split: number | null }} d
 * @returns {{ evalDifficulty: number | null; net: number | null; cost: number }}
 */
export function payoutStats(d) {
  const evalDifficulty = d.target != null && d.target > 0 && d.drawdown > 0 ? d.target / d.drawdown : null;
  const net = d.split != null && d.split > 0 ? (PAYOUT_BASE * d.split) / 100 : null;
  const cost = d.price + (d.activationFee ?? 0);
  return { evalDifficulty, net, cost };
}

/**
 * A rule the firm writes as « None » (or leaves out) is no rule.
 * @param {string | null | undefined} v
 */
export const hasConsistency = (v) => !!v && !/^\s*(none|no|n\/a|—|-)\s*$/i.test(v);

/**
 * The deals, best first: plans on a discount (was > price), scored; ties by firm name then size.
 * @template {DealIn & { was: number | null; firmName: string; size: number }} T
 * @param {T[]} plans
 * @param {number} [limit]
 * @returns {(T & { chance: number; cost: number; score: number })[]}
 */
export function rankDeals(plans, limit = Infinity) {
  return plans
    .filter((p) => p.was != null && p.was > p.price)
    .map((p) => {
      const s = dealScore(p);
      return s ? { ...p, ...s } : null;
    })
    .filter((p) => p != null)
    .sort((a, b) => a.score - b.score || a.firmName.localeCompare(b.firmName, 'en') || a.size - b.size)
    .slice(0, limit);
}
