import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { perpsOfferWords } from '../lib/perps-offer.mjs';
import { proprPerpsFromSnapshot } from './lib/firms/perps-propr.mjs';

// Promo et prix [catalogue, avec code] de chaque compte, recopiés de public/data/perps-firms.json le
// 02/12/2026 (copie figée : ce test ne lit jamais le JSON que la synchro réécrit).
const firm = (promo, programs) => ({
  promo: { code: 'JTNQ', endsAt: null, ...promo },
  programs: Object.entries(programs).map(([name, plans]) => ({ name, plans: plans.map(([price, promoPrice]) => ({ price, promoPrice })) })),
});
const FIRMS = {
  myfundedperps: firm({ discountPct: 25 }, {
    Select: [[40, 30], [100, 75], [190, 142], [360, 270]],
    Signature: [[87, 65], [209, 156], [419, 314], [839, 629]],
    'Elite / Elite 3% DLL': [[99, 74], [194, 145], [482, 361], [959, 719]],
  }),
  breakout: firm({ discountPct: 5, firstPurchase: true }, {
    Classic: [[45, 42.75], [85, 80.75], [215, 204.25], [400, 380], [800, 760]],
    Pro: [[33, 31.35], [65, 61.75], [150, 142.5], [280, 266], [545, 517.75], [1090, 1035.5]],
    Turbo: [[20, 19], [40, 38], [95, 90.25], [180, 171], [330, 313.5], [660, 627]],
  }),
  'vest-markets': firm({ discountPct: 10, instantPct: 5 }, {
    '1-Step': [[22, 19.8], [55, 49.5], [90, 81], [180, 162], [430, 387], [850, 765], [1790, 1611]],
    Instant: [[10, 9.5], [40, 38], [100, 95], [200, 190], [400, 380], [1000, 950], [2000, 1900], [4000, 3800]],
  }),
  'e8-perps': firm({ discountPct: 50, otherPcts: [10] }, {
    'E8 One': [[48, 24], [88, 44], [188, 94], [288, 144], [488, 244], [798, 399], [1598, 799], [1998, 999]],
    'E8 Pro · 6% Max': [[28, 14], [59, 30], [138, 69], [218, 109], [468, 234], [949, 475], [1999, 1000], [2469, 1235]],
    'E8 Pro · 8% Max': [[32, 16], [68, 34], [148, 74], [228, 114], [488, 244], [998, 499], [2098, 1049], [2598, 1299]],
    'E8 Pro · 10% Max': [[48, 24], [78, 39], [159, 80], [249, 125], [539, 270], [1098, 549], [2309, 1155], [2858, 1429]],
    'E8 Classic · 5% Max': [[29, 27], [59, 54], [119, 108], [229, 207], [449, 405]],
  }),
};
const words = (f) => perpsOfferWords(f.promo, f.programs);

test('MFP, Breakout, Vest et E8 gardent la pastille qu\'ils avaient le 02/12/2026', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(FIRMS).map(([id, f]) => [id, words(f)])), {
    myfundedperps: '25% off',
    breakout: '5% off',
    'vest-markets': 'Up to 10% off',
    'e8-perps': 'Up to 50% off',
  });
});

test('Propr : 30 % sur le 1er Max, rien sur les autres comptes, donc « Up to 30% off »', () => {
  const snap = JSON.parse(fs.readFileSync(new URL('./lib/firms/fixtures/perps-propr-2026-12-02.json', import.meta.url), 'utf8'));
  const r = proprPerpsFromSnapshot(snap, { checkedOn: '2026-12-02' });
  assert.equal(perpsOfferWords(r.promo, r.programs), 'Up to 30% off');
});

test('un compte pas encore en vente (« Coming soon », sans prix) ne fait pas varier la remise', () => {
  const f = firm({ discountPct: 20 }, { A: [[100, 80], [null, null]] });
  assert.equal(words(f), '20% off');
});

test('aucune promo en cours : rien sur la carte, même avec des prix sans code', () => {
  assert.equal(perpsOfferWords(null, [{ plans: [{ price: 100, promoPrice: null }] }]), null);
});
