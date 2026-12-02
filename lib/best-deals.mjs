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
// In the payout score a consistency weighs by its % (Angelo, 28/11/2026, « oui » to « la consistency pèse
// selon son % (15 % plus lourd que 40 %) »): +10 % at 40 %, in proportion when stricter, the way it adds
// trading days (100 ÷ X): 20 % → +20 %, 15 % → +27 %. The weight is a proposal awaiting his ok.
export const CONSISTENCY_REF = 40;
// KidMojo's second list (02/12/2026: « Differentiate static, EOD and intraday trailing DD », « Differentiate soft
// and hard DLLs and factor in DLL as a percentage of total DD », « Include minimum trading days to first
// payout »), Angelo 02/12/2026 « ok go » to adding these three. The weights below are a proposal awaiting his ok.
// A trading day the firm makes you trade before the evaluation passes or before the 1st payout: +4 %, the weight
// a 40 % consistency already had as the 2.5 days it adds (100 ÷ 40), so a consistency weighs as before.
export const DAY_MALUS = CONSISTENCY_MALUS / (100 / CONSISTENCY_REF);
// A drawdown that does not trail weighs nothing, one that trails the end-of-day balance +10 %, one that trails
// the equity in real time +20 %. A type no page writes weighs nothing (a rule no page writes counts as none).
export const DD_TYPE_MALUS = { Static: 0, EOD: 0, 'EOD Trailing': 0.1, Intraday: 0.2 };
// A hard daily loss limit (the account is lost) at half the drawdown: +10 %, in proportion when tighter (a
// quarter of the drawdown → +20 %); a soft one (the day stops, the account stays) half of that.
export const DAILY_LOSS_REF = 0.5;
export const SOFT_DAILY_LOSS = 0.5;

/**
 * @typedef {{
 *   price: number;
 *   drawdown: number;
 *   target: number | null;
 *   activationFee?: number | null;
 *   consistency: boolean;
 *   consistencyPct?: number | null;
 *   dailyLoss: boolean;
 *   dailyLossAmount?: number | null;
 *   dailyLossSoft?: boolean;
 *   ddType?: string | null;
 *   minDays?: number | null;
 * }} DealIn
 * dailyLossAmount  the daily loss limit in $ (null: amount unknown, weighed as half the drawdown)
 * dailyLossSoft    true: hitting it stops the day, the account stays
 * ddType           the card's drawdown type: Static, EOD (no trail), EOD Trailing, Intraday
 * minDays          the evaluation's minimum trading days (« Days to Pass: 3 minimum »)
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
 * What it takes to be paid the first time on a funded account, one per plan (`plan.payoutRules` in
 * public/data/prop-firms.json and compare-extra-firms.json). Internal: read by the ranking, never
 * shown (Angelo, 28/11/2026: « c des calcules qu'on a nous pas des choses qu'on montre »). Every
 * value is the firm's own (its help pages or its card), read plan by plan; a key no source states is
 * absent, never guessed. `null` = the firm says there is no such rule. Money in $, gross (before split).
 *
 * @typedef {{
 *   fundedDrawdown?: number;
 *   stageTarget?: number | null;
 *   profitBeforePayout?: number;
 *   buffer?: number;
 *   minPayout?: number;
 *   maxPayout?: number | null;
 *   minDays?: number;
 *   winningDays?: { count: number; minProfit: number } | null;
 *   consistency?: number | null;
 *   split?: number;
 * }} PayoutRules
 *
 * fundedDrawdown      max loss once funded, only when it differs from the evaluation's maxDrawdown
 * stageTarget         profit to make on a stage account between the evaluation and the payout-eligible
 *                     funded account, none of it withdrawn (Traders Launch Premium « buffer stage »
 *                     $1,000 / $2,000 / $3,000); null or 0 = no stage
 * profitBeforePayout  profit the funded account must show before the 1st request can be made
 *                     (Top One « Profit target per payout 5% » = 1,250 on 25K; Traders Launch « +1% »)
 * buffer              profit that must stay in the account at the 1st payout, only what is above it
 *                     can be withdrawn (E8 Signature: the EOD drawdown); 0 = none
 * minPayout           smallest 1st withdrawal
 * maxPayout           cap on the 1st withdrawal; null = no cap
 * minDays             trading days once funded before the 1st request; 0 = none
 * winningDays         profitable days needed before the 1st request, minProfit = $ a day to count; null = none
 * consistency         funded consistency in % (best day ≤ X % of the profit at payout); null = none
 * split               the trader's share of the 1st payout, % (BluSky instant: 50 for the first 30 days)
 */

/** A money rule the firm says it does not have (null), or that none of its pages writes (absent), weighs nothing. */
const amount = (v) => v ?? 0;
/**
 * The payout can only be costed once the firm's own words say what profit it wants before a
 * payout: a threshold, a buffer or a stage (each may be « none »). Without any of them, nothing
 * was read and the plan is not scored.
 */
const profitKnown = (r) => ['profitBeforePayout', 'buffer', 'stageTarget'].some((k) => k in r);

/**
 * KidMojo's payout stats (Discord, 28/11/2026), computed for the ranking and never shown (Angelo,
 * 28/11/2026: « c des calcules qu'on a nous pas des choses qu'on montre »). A rule none of the firm's
 * pages writes counts as none; the profit stats are null when nothing says what profit the firm
 * wants before a payout (profitKnown). No ROI (Angelo, 28/11/2026: « le ROI du 1er
 * payout supprime »).
 *   stage                 the stage account's target (0: none), made before the funded account
 *   toMin / to1K / toMax  funded profit to make before withdrawing the minimum / $1,000 / the cap
 *                         (toMax null: no cap); what must stay in the account (buffer) comes on top,
 *                         and never less than the profit the firm wants before a request
 *   payoutsTo1K           payouts it takes to withdraw $1,000 when the cap is lower
 *   totalTo1K             the evaluation's target + the stage + to1K
 *   minDays               trading days once funded before the 1st request: the firm's minimum, its
 *                         winning days, and a consistency of X % (best day ≤ X % of the profit) needs at
 *                         least 100 ÷ X days (15 % → 7)
 *   fundedDifficulty      to1K ÷ the funded drawdown
 * @param {{ drawdown: number; target: number | null; payoutRules?: PayoutRules | null }} d
 */
export function fundedStats(d) {
  const r = d.payoutRules;
  if (!r) return null;
  const dd = r.fundedDrawdown ?? d.drawdown;
  const known = profitKnown(r);
  // `payouts` requests to withdraw it: a profit the firm wants before EACH request (Top One Ignite « 5% of
  // your initial account balance », then 5 % of the balance after the previous payout) is made again for
  // each one; a buffer stays in the account once.
  const profitTo = (withdraw, payouts = 1) => Math.max(payouts * amount(r.profitBeforePayout), amount(r.buffer) + withdraw);
  const payoutsTo1K = r.maxPayout != null && r.maxPayout < PAYOUT_BASE ? Math.ceil(PAYOUT_BASE / r.maxPayout) : 1;
  const to1K = known ? profitTo(Math.max(PAYOUT_BASE, amount(r.minPayout)), payoutsTo1K) : null;
  return {
    toMin: known ? profitTo(amount(r.minPayout)) : null,
    to1K,
    toMax: known && r.maxPayout != null ? profitTo(r.maxPayout) : null,
    payoutsTo1K,
    stage: amount(r.stageTarget),
    totalTo1K: to1K == null ? null : (d.target ?? 0) + amount(r.stageTarget) + to1K,
    minDays: Math.max(1, amount(r.minDays), r.winningDays?.count ?? 0, r.consistency ? Math.ceil(100 / r.consistency) : 0),
    fundedDifficulty: to1K == null || !(dd > 0) ? null : to1K / dd,
  };
}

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
 * The score once the payout rules count (proposal of 28/11/2026, waiting for Angelo's ok): the same
 * chance logic as the evaluation, carried on to the funded account. Funded chance = funded drawdown ÷
 * (funded drawdown + to1K); blowing it means buying the evaluation again, so the average cost to touch
 * the first $1,000 = cost to get funded ÷ funded chance. Score = that cost, with the evaluation's
 * consistency / daily loss malus, per $1,000 that lands in the trader's pocket (× split). Lower is better.
 * null when a payout rule it needs is unknown.
 * @param {DealIn & { split?: number | null; payoutRules?: PayoutRules | null }} d
 */
export function payoutDealScore(d) {
  const base = dealScore(d);
  const f = fundedStats(d);
  const split = d.payoutRules?.split ?? d.split;
  if (!base || !f || f.to1K == null || !(split > 0)) return null;
  const dd = d.payoutRules?.fundedDrawdown ?? d.drawdown;
  // A stage account is one more target to reach before the funded one, the drawdown of the plan.
  const stageChance = f.stage > 0 ? d.drawdown / (d.drawdown + f.stage) : 1;
  const fundedChance = (dd / (dd + f.to1K)) * stageChance;
  const costTo1K = base.cost / fundedChance;
  const net = (PAYOUT_BASE * split) / 100;
  // The days to trade before the 1st payout weigh, the evaluation's and the funded account's each: the firm's
  // minimum, its winning days, and a consistency of X % (100 ÷ X days). The consistency of the evaluation is the
  // card's, the funded one is in its payout rules; an instant account has a single one, the card's.
  const instant = !(d.target != null && d.target > 0);
  const cardPct = d.consistencyPct ?? (d.consistency ? CONSISTENCY_REF : null);
  const fundedPct = d.payoutRules && 'consistency' in d.payoutRules ? d.payoutRules.consistency : instant ? cardPct : null;
  const evalDays = instant ? 0 : phaseDays(d.minDays, null, cardPct);
  const fundedDays = phaseDays(d.payoutRules?.minDays, d.payoutRules?.winningDays?.count, fundedPct);
  const malus = 1 + DAY_MALUS * (evalDays + fundedDays) + dailyLossMalus(d) + (DD_TYPE_MALUS[d.ddType ?? ''] ?? 0);
  // Trading days to the 1st payout, evaluation then funded (internal, never shown).
  const daysToPayout = (instant ? 0 : Math.max(1, Math.ceil(evalDays))) + f.minDays;
  return { ...base, fundedChance, costTo1K, net, minDays: f.minDays, daysToPayout, score: (costTo1K * malus * PAYOUT_BASE) / net };
}

/**
 * The days a phase makes you trade: its minimum (a 1-day minimum binds nobody), its winning days, and
 * 100 ÷ X for a consistency of X % (best day ≤ X % of the profit). 0: no such rule.
 * @param {number | null | undefined} minDays @param {number | null | undefined} winning @param {number | null | undefined} pct
 */
const phaseDays = (minDays, winning, pct) =>
  Math.max(minDays != null && minDays > 1 ? minDays : 0, winning ?? 0, pct != null && pct > 0 ? 100 / pct : 0);

/**
 * +10 % for a hard daily loss limit at half the drawdown, in proportion when tighter; half of it when soft.
 * @param {DealIn} d
 */
const dailyLossMalus = (d) => {
  if (!d.dailyLoss) return 0;
  const share = d.dailyLossAmount != null && d.dailyLossAmount > 0 && d.drawdown > 0 ? d.dailyLossAmount / d.drawdown : DAILY_LOSS_REF;
  return ((DAILY_LOSS_MALUS * DAILY_LOSS_REF) / share) * (d.dailyLossSoft ? SOFT_DAILY_LOSS : 1);
};

/**
 * A rule the firm writes as « None » (or leaves out) is no rule.
 * @param {string | null | undefined} v
 */
export const hasConsistency = (v) => !!v && !/^\s*(none|no|n\/a|—|-)\s*$/i.test(v);

/**
 * The % a consistency rule writes (« 15% » → 15); null: no rule, or no % written.
 * @param {string | null | undefined} v
 */
export const consistencyPct = (v) => {
  const m = hasConsistency(v) ? /(\d+(?:\.\d+)?)/.exec(String(v)) : null;
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
};

/**
 * The deals, best first: plans on a discount (was > price), scored on what the first $1,000 paid out
 * costs (payoutDealScore); a plan whose payout rules were never read is left out. Ties by firm name
 * then size.
 * @template {DealIn & { was: number | null; firmName: string; size: number; split?: number | null; payoutRules?: PayoutRules | null }} T
 * @param {T[]} plans
 * @param {number} [limit]
 * @returns {(T & { chance: number; cost: number; fundedChance: number; costTo1K: number; net: number; minDays: number; score: number })[]}
 */
export function rankDeals(plans, limit = Infinity) {
  return plans
    .filter((p) => p.was != null && p.was > p.price)
    .map((p) => {
      const s = payoutDealScore(p);
      return s ? { ...p, ...s } : null;
    })
    .filter((p) => p != null)
    .sort((a, b) => a.score - b.score || a.firmName.localeCompare(b.firmName, 'en') || a.size - b.size)
    .slice(0, limit);
}
