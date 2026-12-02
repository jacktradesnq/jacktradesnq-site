import test from 'node:test';
import assert from 'node:assert/strict';
import { dealScore, hasConsistency, rankDeals } from '../lib/best-deals.mjs';

const plan = (o) => ({ firmName: 'A', size: 50000, was: 200, consistency: false, dailyLoss: false, activationFee: 0, ...o });

test('chance de passer = drawdown ÷ (drawdown + target), compte instant = 100 %', () => {
  assert.equal(dealScore(plan({ price: 100, drawdown: 2000, target: 3000 })).chance, 0.4);
  assert.equal(dealScore(plan({ price: 100, drawdown: 2000, target: null })).chance, 1);
});

test('coût moyen = prix ÷ chance + activation fee, puis par 1 000 $ de drawdown', () => {
  // Top One Elite Access 150K, 27/11/2026 : 39 $ + 269 $ d'activation, DD 4 000, target 6 000.
  const s = dealScore(plan({ price: 39, drawdown: 4000, target: 6000, activationFee: 269 }));
  assert.equal(Math.round(s.cost * 100) / 100, 366.5);
  assert.equal(Math.round(s.score * 100) / 100, 91.63);
});

test('consistency +10 %, daily loss +10 %', () => {
  const base = dealScore(plan({ price: 100, drawdown: 1000, target: null })).score;
  assert.equal(dealScore(plan({ price: 100, drawdown: 1000, target: null, consistency: true })).score, base * 1.1);
  assert.equal(
    Math.round(dealScore(plan({ price: 100, drawdown: 1000, target: null, consistency: true, dailyLoss: true })).score * 1e6),
    Math.round(base * 1.2 * 1e6),
  );
});

test('« None » n\'est pas une règle de consistency', () => {
  assert.equal(hasConsistency('None'), false);
  assert.equal(hasConsistency(undefined), false);
  assert.equal(hasConsistency('40%'), true);
});

test('seuls les plans remisés dont les règles de payout ont été lues sont classés, le moins cher au 1er 1 000 $ en premier', () => {
  const pr = { profitBeforePayout: 0, split: 100 };
  const ranked = rankDeals([
    plan({ firmName: 'Cher', price: 300, was: 400, drawdown: 1000, target: null, payoutRules: pr }),
    plan({ firmName: 'Pas remisé', price: 10, was: null, drawdown: 5000, target: null, payoutRules: pr }),
    plan({ firmName: 'Prix égal', price: 10, was: 10, drawdown: 5000, target: null, payoutRules: pr }),
    plan({ firmName: 'Payout jamais lu', price: 1, drawdown: 5000, target: null }),
    plan({ firmName: 'Bon', price: 100, drawdown: 2000, target: null, payoutRules: pr }),
  ]);
  assert.deepEqual(ranked.map((r) => r.firmName), ['Bon', 'Cher']);
});

test('limite du nombre de deals', () => {
  const ranked = rankDeals(
    [1, 2, 3].map((i) => plan({ firmName: `F${i}`, price: i * 10, drawdown: 1000, target: null, payoutRules: { buffer: 0, split: 90 } })),
    2,
  );
  assert.equal(ranked.length, 2);
});

test('stats du 1er payout sur 1 000 $ (liste de KidMojo, 28/11), sans ROI', async () => {
  const { payoutStats } = await import('../lib/best-deals.mjs');
  // Top One Elite Access 150K : 39 $ + 269 $ d'activation, target 6 000, DD 4 000, split 90 %.
  const s = payoutStats({ price: 39, activationFee: 269, drawdown: 4000, target: 6000, split: 90 });
  assert.equal(s.evalDifficulty, 1.5);
  assert.equal(s.net, 900);
  assert.equal(s.cost, 308);
  assert.equal('roi' in s, false);
  // Compte instant : pas d'éval ; split inconnu : pas de net.
  const i = payoutStats({ price: 319, drawdown: 6000, target: null, split: null });
  assert.equal(i.evalDifficulty, null);
  assert.equal(i.net, null);
});

test('stats funded de KidMojo (28/11), calcul interne : profit à faire, jours, difficulté', async () => {
  const { fundedStats } = await import('../lib/best-deals.mjs');
  // Ignite-like : 5 % de profit avant de demander sur 25K, cap 500 $ par payout, consistency 15 %.
  const ig = fundedStats({
    drawdown: 1000,
    target: 1500,
    payoutRules: { profitBeforePayout: 1250, buffer: 0, minPayout: 250, maxPayout: 500, minDays: 0, winningDays: null, consistency: 15, split: 90 },
  });
  assert.equal(ig.toMin, 1250);
  // Deux payouts de 500 $ (plafond), l'objectif de 5 % refait avant chacun.
  assert.equal(ig.payoutsTo1K, 2);
  assert.equal(ig.to1K, 2500);
  assert.equal(ig.toMax, 1250);
  assert.equal(ig.totalTo1K, 4000);
  assert.equal(ig.minDays, 7);
  assert.equal(ig.fundedDifficulty, 2.5);
  // Buffer E8-like : le drawdown reste dans le compte, seul le dessus se retire ; 5 jours gagnants.
  const e8 = fundedStats({
    drawdown: 2000,
    target: 3000,
    payoutRules: { profitBeforePayout: 0, buffer: 2000, minPayout: 100, maxPayout: null, minDays: 0, winningDays: { count: 5, minProfit: 150 }, consistency: null, split: 80 },
  });
  assert.equal(e8.toMin, 2100);
  assert.equal(e8.to1K, 3000);
  assert.equal(e8.toMax, null);
  assert.equal(e8.payoutsTo1K, 1);
  assert.equal(e8.minDays, 5);
  assert.equal(e8.fundedDifficulty, 1.5);
  // Drawdown funded différent de l'éval.
  assert.equal(fundedStats({ drawdown: 2000, target: null, payoutRules: { fundedDrawdown: 2500, buffer: 0, profitBeforePayout: 0 } }).fundedDifficulty, 0.4);
  // Rien ne dit quel profit la firme veut avant un payout : pas de stat de profit.
  const inc = fundedStats({ drawdown: 1000, target: 1500, payoutRules: { minPayout: 500 } });
  assert.equal(inc.to1K, null);
  // Une règle qu'aucune page n'écrit compte comme absente (jours : 1 minimum).
  assert.equal(inc.minDays, 1);
  // Étape « buffer stage » (Traders Launch Premium) : un objectif de plus avant le funded.
  const st = fundedStats({ drawdown: 1000, target: 2000, payoutRules: { stageTarget: 1000, profitBeforePayout: 1000, maxPayout: null } });
  assert.equal(st.stage, 1000);
  assert.equal(st.to1K, 1000);
  assert.equal(st.totalTo1K, 4000);
  assert.equal(fundedStats({ drawdown: 1000, target: 1500, payoutRules: null }), null);
});

test('score avec le payout : coût moyen pour toucher 1 000 $ nets (éval puis funded)', async () => {
  const { payoutDealScore } = await import('../lib/best-deals.mjs');
  // Éval : chance 1000/(1000+1500) = 0,4 → 40 / 0,4 = 100 $ pour être funded.
  // Funded : 1 250 $ à faire sur 1 000 $ de drawdown (plafond 1 000 $, un seul payout) → chance
  // 1000/2250 = 0,444… → 225 $ pour toucher. 1 000 $ bruts à 90 % = 900 $ nets → 250 $ par 1 000 $ nets.
  const s = payoutDealScore(plan({
    price: 40, drawdown: 1000, target: 1500, split: 80,
    payoutRules: { profitBeforePayout: 1250, buffer: 0, minPayout: 250, maxPayout: 1000, split: 90 },
  }));
  assert.equal(Math.round(s.fundedChance * 1e4) / 1e4, 0.4444);
  assert.equal(Math.round(s.costTo1K * 100) / 100, 225);
  assert.equal(s.net, 900);
  assert.equal(Math.round(s.score * 100) / 100, 250);
  // Malus de l'éval gardés (consistency, daily loss).
  const m = payoutDealScore(plan({ price: 40, drawdown: 1000, target: 1500, consistency: true, payoutRules: { profitBeforePayout: 1250, buffer: 0, split: 90 } }));
  assert.equal(Math.round(m.score * 100) / 100, 275);
  // Règle du payout inconnue = pas de score (jamais deviné).
  assert.equal(payoutDealScore(plan({ price: 40, drawdown: 1000, target: 1500, payoutRules: { split: 90 } })), null);
  assert.equal(payoutDealScore(plan({ price: 40, drawdown: 1000, target: 1500 })), null);
});

test('score avec une étape stage : sa chance multiplie celle du funded', async () => {
  const { payoutDealScore } = await import('../lib/best-deals.mjs');
  // Éval 1000/(1000+2000) = 1/3 → 30 / (1/3) = 90 $ ; stage 1000/2000 = 0,5 ; funded 1000/2000 = 0,5.
  // 90 / 0,25 = 360 $ ; 1 000 $ à 80 % = 800 $ nets → 450 $ par 1 000 $ nets.
  const s = payoutDealScore(plan({ price: 30, drawdown: 1000, target: 2000, payoutRules: { stageTarget: 1000, profitBeforePayout: 1000, split: 80 } }));
  assert.equal(Math.round(s.costTo1K), 360);
  assert.equal(Math.round(s.score), 450);
});

test('consistency pesée selon son % (Angelo 28/11 : « oui ») : +10 % à 40 %, proportionnel quand plus stricte', async () => {
  const { payoutDealScore, consistencyPct } = await import('../lib/best-deals.mjs');
  assert.equal(consistencyPct('15%'), 15);
  assert.equal(consistencyPct('None'), null);
  assert.equal(consistencyPct(undefined), null);
  const rules = { profitBeforePayout: 1000, buffer: 0, maxPayout: null, split: 100 };
  const none = payoutDealScore(plan({ price: 100, drawdown: 1000, target: null, payoutRules: rules })).score;
  // Compte instant : une seule règle (la carte = le funded), 15 % → +10 % × 40 / 15.
  const ig = payoutDealScore(plan({ price: 100, drawdown: 1000, target: null, consistency: true, consistencyPct: 15, payoutRules: { ...rules, consistency: 15 } }));
  assert.equal(Math.round((ig.score / none) * 1e4) / 1e4, Math.round((1 + 4 / 15) * 1e4) / 1e4);
  // Éval : la carte (40 % → +10 %) et le funded (20 % → +20 %) pèsent chacun.
  const base = payoutDealScore(plan({ price: 100, drawdown: 1000, target: 1000, payoutRules: rules })).score;
  const both = payoutDealScore(plan({ price: 100, drawdown: 1000, target: 1000, consistency: true, consistencyPct: 40, payoutRules: { ...rules, consistency: 20 } }));
  assert.equal(Math.round((both.score / base) * 1e6), 1.3e6);
  // Funded « None » (null) : rien de plus que la carte.
  const evalOnly = payoutDealScore(plan({ price: 100, drawdown: 1000, target: 1000, consistency: true, consistencyPct: 40, payoutRules: { ...rules, consistency: null } }));
  assert.equal(Math.round((evalOnly.score / base) * 1e6), 1.1e6);
});

test('type de drawdown, daily loss soft/hard en % du drawdown, jours minimum (KidMojo 02/12, Angelo « ok go »)', async () => {
  const { payoutDealScore } = await import('../lib/best-deals.mjs');
  const rules = { profitBeforePayout: 1000, buffer: 0, maxPayout: null, split: 100 };
  const base = payoutDealScore(plan({ price: 100, drawdown: 1000, target: 1000, payoutRules: rules })).score;
  const ratio = (o, r = rules) => Math.round((payoutDealScore(plan({ price: 100, drawdown: 1000, target: 1000, payoutRules: r, ...o })).score / base) * 1e6) / 1e6;
  // Drawdown : statique 0, EOD trailing +10 %, intraday +20 %, type non écrit 0.
  assert.equal(ratio({ ddType: 'Static' }), 1);
  assert.equal(ratio({ ddType: 'EOD' }), 1);
  assert.equal(ratio({ ddType: 'EOD Trailing' }), 1.1);
  assert.equal(ratio({ ddType: 'Intraday' }), 1.2);
  assert.equal(ratio({ ddType: null }), 1);
  // Daily loss hard : +10 % à la moitié du drawdown, +20 % au quart ; soft = la moitié ; montant inconnu = moitié du drawdown.
  assert.equal(ratio({ dailyLoss: true, dailyLossAmount: 500 }), 1.1);
  assert.equal(ratio({ dailyLoss: true, dailyLossAmount: 250 }), 1.2);
  assert.equal(ratio({ dailyLoss: true, dailyLossAmount: 250, dailyLossSoft: true }), 1.1);
  assert.equal(ratio({ dailyLoss: true, dailyLossAmount: null }), 1.1);
  assert.equal(ratio({ dailyLoss: false, dailyLossAmount: 250 }), 1);
  // Jours : +4 % par jour ; un minimum de 1 jour ne compte pas ; consistency 40 % = 2,5 jours (+10 %) comme avant ;
  // on garde le plus long des deux (3 jours min. et consistency 40 % → 3 jours, +12 %).
  assert.equal(ratio({ minDays: 1 }), 1);
  assert.equal(ratio({ minDays: 3 }), 1.12);
  assert.equal(ratio({ consistency: true, consistencyPct: 40 }), 1.1);
  assert.equal(ratio({ minDays: 3, consistency: true, consistencyPct: 40 }), 1.12);
  // Funded : 5 jours gagnants avec une consistency de 35 % → 5 jours (+20 %), pas les deux.
  assert.equal(ratio({}, { ...rules, winningDays: { count: 5, minProfit: 100 }, consistency: 35 }), 1.2);
  // Jours jusqu'au 1er payout (interne) : éval 3 jours + funded 5.
  const s = payoutDealScore(plan({ price: 100, drawdown: 1000, target: 1000, minDays: 3, payoutRules: { ...rules, winningDays: { count: 5, minProfit: 100 } } }));
  assert.equal(s.daysToPayout, 8);
});
