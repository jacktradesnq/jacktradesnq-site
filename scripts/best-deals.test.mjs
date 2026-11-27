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

test('seuls les plans remisés sont classés, le moins cher par 1 000 $ de drawdown en premier', () => {
  const ranked = rankDeals([
    plan({ firmName: 'Cher', price: 300, was: 400, drawdown: 1000, target: null }),
    plan({ firmName: 'Pas remisé', price: 10, was: null, drawdown: 5000, target: null }),
    plan({ firmName: 'Prix égal', price: 10, was: 10, drawdown: 5000, target: null }),
    plan({ firmName: 'Bon', price: 100, drawdown: 2000, target: null }),
  ]);
  assert.deepEqual(ranked.map((r) => r.firmName), ['Bon', 'Cher']);
});

test('limite du nombre de deals', () => {
  const ranked = rankDeals([1, 2, 3].map((i) => plan({ firmName: `F${i}`, price: i * 10, drawdown: 1000, target: null })), 2);
  assert.equal(ranked.length, 2);
});
