// Parsing tests for the rule-drift check, run against a saved card. No network,
// no browser.
// Run: node --test scripts/check-rule-drift.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  handCheck,
  e8CardRules,
  tradersLaunchRules,
  BROKEN,
} from './check-rule-drift.mjs';
import { readBluSky } from './lib/firms/blusky.mjs';

// Captured 2026-10-21 from the configurator on e8futures.com (Signature $25K panel).
const E8_PANELS = JSON.parse(
  readFileSync(new URL('./lib/firms/fixtures/e8-configurator-2026-10-21.json', import.meta.url), 'utf8'),
);
const E8_CARD = E8_PANELS[0].text;

test('an E8 panel that no longer lists contracts leaves the field unclaimed', () => {
  // Their Signature cards dropped the contract row in August: the word
  // "contract" appears zero times on that page now. Unclaimed sends it to the
  // manual list; claiming it broken cried scraper failure four times a day.
  const card = e8CardRules(E8_CARD);
  assert.equal(card.programName, 'E8 Signature Futures');
  assert.equal(card.size, 25000);
  assert.equal(card.rules.profitTarget, 1500);
  assert.equal(card.rules.maxDrawdown, 1000);
  assert.equal('contracts' in card.rules, false);
});

test('the Signature funded-account 35% is not read as the challenge consistency', () => {
  assert.equal(e8CardRules(E8_CARD).rules.consistency, null);
  assert.equal(e8CardRules(E8_PANELS[4].text).rules.consistency, '40%');
});

test('the contract row coming back is read again, never left to the manual list', () => {
  const back = E8_CARD.replace('PERFORMANCE RULES', 'Max contracts\n5\n\nPERFORMANCE RULES');
  assert.deepEqual(e8CardRules(back).rules.contracts, { minis: 5, micros: null });
});

test('a contract row present but unreadable is a broken scraper, not an absent rule', () => {
  const mangled = E8_CARD.replace('PERFORMANCE RULES', 'Max contracts\nask support\n\nPERFORMANCE RULES');
  assert.equal(e8CardRules(mangled).rules.contracts, BROKEN);
});

test('a drawdown row the panel lost is broken, not zero', () => {
  const lost = E8_CARD.replace('EOD Dynamic Drawdown\n$1,000\nPass in', 'Pass in');
  assert.equal(e8CardRules(lost).rules.maxDrawdown, BROKEN);
});

/* ------- rules read by hand: how long that reading is worth trusting ------- */

test('a firm read by hand recently is not a broken scraper', () => {
  const r = handCheck({ rulesCheckedAt: '2026-08-21' }, '2026-09-10');
  assert.equal(r.days, 20);
  assert.equal(r.expired, false);
});

test('an old reading stops covering for an unreadable site', () => {
  const r = handCheck({ rulesCheckedAt: '2026-08-21' }, '2026-10-30');
  assert.equal(r.days, 70);
  assert.equal(r.expired, true);
});

test('a stamp written one day ahead of UTC reads as today, not as the future', () => {
  assert.equal(handCheck({ rulesCheckedAt: '2026-08-21' }, '2026-08-20').days, 0);
});

test('no reading at all is no excuse', () => {
  assert.equal(handCheck({}, '2026-08-21'), null);
  assert.equal(handCheck({ rulesCheckedAt: 'un jour' }, '2026-08-21').expired, true);
});

/* ------- BluSky: checkout API, cross-checked by the blusky.pro plans table ------- */

// Captured 2026-11-28: the checkout product list and the blusky.pro plans page.
const BLUSKY_PRODUCTS = JSON.parse(
  readFileSync(new URL('./lib/firms/fixtures/blusky-products-2026-11-28.json', import.meta.url), 'utf8'),
);
const BLUSKY_PLANS = readFileSync(new URL('./lib/firms/fixtures/blusky-plans-2026-11-28.html', import.meta.url), 'utf8');

test('every BluSky plan of the JSON is returned by the extractor, its rules equal to the JSON or left out', () => {
  const { rules } = readBluSky(BLUSKY_PRODUCTS, BLUSKY_PLANS);
  const bs = DATA.firms.find((f) => f.id === 'blusky');
  for (const program of bs.programs) {
    for (const plan of program.plans) {
      const m = rules.find((r) => r.programName === program.name && r.size === plan.size);
      assert.ok(m, `${program.name} ${plan.size}: not returned`);
      // Left out (undefined) only where BluSky's pages disagree: skipped, never a drift.
      for (const field of ['profitTarget', 'maxDrawdown']) {
        if (field in m.rules) assert.equal(m.rules[field], plan[field], `${program.name} ${plan.size} ${field}`);
      }
      assert.equal(typeof m.rules.consistency, 'string', `${program.name} ${plan.size} consistency`);
    }
  }
});

test('BluSky: where its own pages disagree, the field is skipped (never a drift) and the log says why', () => {
  const { rules, notes } = readBluSky(BLUSKY_PRODUCTS, BLUSKY_PLANS);
  const at = (program, size) => rules.find((r) => r.programName === program && r.size === size).rules;
  // Checkout 2 minis / 25 micros and 1 / 15, blusky.pro and the help center 4 / 40 and 1 / 10.
  assert.equal('contracts' in at('Propel', 25000), false);
  assert.equal('contracts' in at('Propel', 150000), false);
  // Checkout $20,001 / $5,001 (rounded percentages), blusky.pro $20,000 / $5,000; checkout daily
  // loss $20,001 above the max drawdown.
  for (const field of ['profitTarget', 'maxDrawdown', 'dailyLoss']) assert.equal(field in at('Propel', 300000), false);
  assert.equal(notes.filter((n) => /sources BluSky en desaccord/.test(n)).length, 5);
  // The Propel evaluation is at 55% on all three pages (JSON 34% on 19/11): a drift.
  assert.equal(at('Propel', 50000).consistency, '55%');
  assert.equal(at('Orbit', 50000).consistency, 'None');
  assert.equal(at('Launch', 50000).dailyLoss, null);
  assert.equal(at('Instant Funded', 50000).dailyLoss, 1000);
  assert.equal(at('Instant Funded', 50000).profitTarget, null);
});

test('BluSky: a checkout rule that cannot be read and that nothing cross-checks is broken', () => {
  const list = structuredClone(BLUSKY_PRODUCTS);
  list.find((g) => g.challenge_type === 'Direct 2 Funded').products[0].challenge.phases[0].minis_limit = null;
  const r = readBluSky(list, BLUSKY_PLANS).rules.find((x) => x.programName === 'Direct 2 Funded').rules;
  // blusky.pro writes « 5 Mini / 50 Micros » for it: the plans table still answers.
  assert.equal(r.contracts, '5 minis or 50 micros');
  list.find((g) => g.challenge_type === 'Direct 2 Funded').products[0].challenge.phases[0].maximum_drawdown_amount = 'n/a';
  const r2 = readBluSky(list, BLUSKY_PLANS).rules.find((x) => x.programName === 'Direct 2 Funded').rules;
  assert.match(r2.maxDrawdown.broken, /maxDrawdown illisible/);
});

/* ------- Traders Launch: the #pricing snapshot, not the old « 1-Step » cards ------- */

// Captured 2026-10-21 from traderslaunch.com #pricing (every tab, every split, Legacy NYC).
const TL_SNAP = JSON.parse(
  readFileSync(new URL('./lib/firms/fixtures/traderslaunch-pricing-2026-10-21.json', import.meta.url), 'utf8'),
);
// Copie figée du JSON du site, pas le fichier vivant que le bot réécrit chaque jour : ce test a bloqué la
// synchro du 06 au 19/11/2026 (Angelo, 19/11/2026 : « oui » à assouplir les tests figés).
const DATA = JSON.parse(readFileSync(new URL('./lib/firms/fixtures/prop-firms-snapshot-2026-11-19.json', import.meta.url), 'utf8'));

test('every Traders Launch plan of the JSON is returned by the extractor', () => {
  const rules = tradersLaunchRules(TL_SNAP);
  const tl = DATA.firms.find((f) => f.id === 'traders-launch');
  // Un drop (programme « Drop ») ne vit que le temps de sa vente : le releve fige du 21/10 n'en a pas.
  for (const program of tl.programs.filter((p) => p.name !== 'Drop')) {
    for (const plan of program.plans) {
      const m = rules.find((r) => r.programName === program.name && r.size === plan.size);
      assert.ok(m, `${program.name} ${plan.size}: not returned`);
      assert.equal(m.rules.profitTarget, plan.profitTarget, `${program.name} ${plan.size} profitTarget`);
      assert.equal(m.rules.maxDrawdown, plan.maxDrawdown, `${program.name} ${plan.size} maxDrawdown`);
      assert.equal(m.rules.consistency, plan.consistency, `${program.name} ${plan.size} consistency`);
    }
  }
  assert.ok(!rules.some((r) => r.programName === '1-Step'));
});

test('Traders Launch: the card rules, read as the drift check compares them', () => {
  const rules = tradersLaunchRules(TL_SNAP);
  const premium = rules.find((r) => r.programName === 'Premium' && r.size === 100000).rules;
  assert.deepEqual(premium, {
    profitTarget: 2000,
    maxDrawdown: 1000,
    contracts: { minis: 2, micros: 20 },
    consistency: '40%',
    dailyLoss: null,
  });
  // No daily loss limit on any account (traderslaunch.com/futures/rules, 21/10/2026).
  const stat = rules.find((r) => r.programName === 'Static' && r.size === 50000).rules;
  assert.equal(stat.dailyLoss, null);
  assert.equal(stat.consistency, '50%');
});

test('Traders Launch: a card that lost its fee throws, the firm is reported broken', () => {
  const snap = structuredClone(TL_SNAP);
  const card = snap.views.find((v) => v.account === 'Premium').splits.find((s) => s.split === 80).cards[0];
  card.text = card.text.replace('One-Time Fee', 'Fee');
  assert.throws(() => tradersLaunchRules(snap), /One-Time Fee/);
});

// Captured 2026-11-19: the « TL Drops » tab sells the Rapid 25K drop, whose card writes its
// limit as « Contract Limit » (« 10 micros total; no minis » + an explanation glued on by the
// renderer), not « Starts at … ». The 27/11/2026 check reported it unreadable.
const TL_SNAP_1119 = JSON.parse(
  readFileSync(new URL('./lib/firms/fixtures/traderslaunch-pricing-2026-11-19.json', import.meta.url), 'utf8'),
);

test('Traders Launch Drop: the contract limit is read, 10 micros and no minis', () => {
  const rules = tradersLaunchRules(TL_SNAP_1119);
  const drop = rules.find((r) => r.programName === 'Drop' && r.size === 25000).rules;
  assert.deepEqual(drop.contracts, { minis: 0, micros: 10 });
  const premium = rules.find((r) => r.programName === 'Premium' && r.size === 100000).rules;
  assert.deepEqual(premium.contracts, { minis: 2, micros: 20 });
});

test('Traders Launch Drop: a contract limit the card no longer states is still a broken scraper', () => {
  const snap = structuredClone(TL_SNAP_1119);
  for (const c of snap.views.find((v) => v.account === 'TL Drops').splits[0].cards) {
    c.text = c.text.replace(/Contract Limit\n[^\n]*/, 'Contract Limit\nask support');
  }
  const drop = tradersLaunchRules(snap).find((r) => r.programName === 'Drop').rules;
  assert.equal(drop.contracts, BROKEN);
});
