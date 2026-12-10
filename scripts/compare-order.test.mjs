import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRICE_SLIDER, defaultOrder, filterRows, firmMatches, firstNumber, pickedFirst, sliderBudget, sortBy, togglePick } from '../lib/compare-order.mjs';

const rows = [
  { key: 'v50', firmName: 'Vest Markets', firmId: 'vest', size: 50000, steps: '1 Step', price: 400, lossType: 'Static', dailyLoss: 'both' },
  { key: 'b100', firmName: 'BluSky', firmId: 'blusky', size: 100000, steps: 'Evaluation', price: 59, lossType: 'EOD Trail', dailyLoss: null },
  { key: 'b50', firmName: 'BluSky', firmId: 'blusky', size: 50000, steps: 'Evaluation', price: 49, lossType: 'Static', dailyLoss: null },
  { key: 'b50i', firmName: 'BluSky', firmId: 'blusky', size: 50000, steps: 'Instant', price: null, lossType: 'Intraday Trail', dailyLoss: 'with' },
  { key: 'e25', firmName: 'E8 Markets', firmId: 'e8', size: 25000, steps: 'Evaluation', price: 90, lossType: 'EOD Trail', dailyLoss: 'without' },
];
const keys = (rs) => rs.map((r) => r.key);

test('default order: firm A to Z, then size, ties keep the source order', () => {
  assert.deepEqual(keys(defaultOrder(rows)), ['b50', 'b50i', 'b100', 'e25', 'v50']);
});

test('sorting a column never leaves the empty cells on top', () => {
  const ordered = defaultOrder(rows);
  assert.deepEqual(keys(sortBy(ordered, (r) => r.price, 'asc')), ['b50', 'b100', 'e25', 'v50', 'b50i']);
  assert.deepEqual(keys(sortBy(ordered, (r) => r.price, 'desc')), ['v50', 'e25', 'b100', 'b50', 'b50i']);
  assert.deepEqual(keys(sortBy(ordered, (r) => r.steps, 'asc')), ['v50', 'b50', 'b100', 'e25', 'b50i']);
});

test('filters: firm, size, steps, budget against the price shown', () => {
  const price = (r) => r.price;
  assert.deepEqual(keys(filterRows(rows, { firmIds: ['blusky'] }, price)), ['b100', 'b50', 'b50i']);
  assert.deepEqual(keys(filterRows(rows, { firmIds: ['blusky', 'e8'] }, price)), ['b100', 'b50', 'b50i', 'e25']);
  assert.equal(filterRows(rows, { firmIds: [] }, price).length, rows.length);
  assert.deepEqual(keys(filterRows(rows, { size: 50000 }, price)), ['v50', 'b50', 'b50i']);
  assert.deepEqual(keys(filterRows(rows, { steps: 'Instant' }, price)), ['b50i']);
  // A plan with no price (coming soon) is not "under budget".
  assert.deepEqual(keys(filterRows(rows, { maxPrice: 90 }, price)), ['b100', 'b50', 'e25']);
  assert.equal(filterRows(rows, { firmIds: ['blusky'], maxPrice: 10 }, price).length, 0);
});

test('max price slider: 1 to 500, the end of the rail is no limit', () => {
  const price = (r) => r.price;
  assert.deepEqual(PRICE_SLIDER, { min: 1, max: 500 });
  assert.equal(sliderBudget(500), null);
  assert.equal(sliderBudget(1), 1);
  assert.equal(sliderBudget(90), 90);
  assert.equal(sliderBudget(Number.NaN), null);
  // At the end of the rail every plan stays, a plan with no price included; below it, only a price under budget.
  assert.equal(filterRows(rows, { maxPrice: sliderBudget(500) }, price).length, rows.length);
  assert.deepEqual(keys(filterRows(rows, { maxPrice: sliderBudget(59) }, price)), ['b100', 'b50']);
});

test('filters: max loss type, daily loss limit (a plan sold both ways passes either, an unpublished one neither)', () => {
  const price = (r) => r.price;
  assert.deepEqual(keys(filterRows(rows, { lossType: 'EOD Trail' }, price)), ['b100', 'e25']);
  assert.deepEqual(keys(filterRows(rows, { dailyLoss: 'with' }, price)), ['v50', 'b50i']);
  assert.deepEqual(keys(filterRows(rows, { dailyLoss: 'without' }, price)), ['v50', 'e25']);
  assert.deepEqual(keys(filterRows(rows, { dailyLoss: null, lossType: null, firmIds: null }, price)), keys(rows));
});

test('filters: activation fee, from its column (a fee not published passes neither)', () => {
  const price = (r) => r.price;
  const fees = [
    { ...rows[1], key: 'none', cells: { activation: { sort: 0 } } },
    { ...rows[1], key: 'fee', cells: { activation: { sort: 99 } } },
    { ...rows[1], key: 'unknown', cells: {} },
  ];
  assert.deepEqual(keys(filterRows(fees, { activation: 'without' }, price)), ['none']);
  assert.deepEqual(keys(filterRows(fees, { activation: 'with' }, price)), ['fee']);
  assert.deepEqual(keys(filterRows(fees, { activation: null }, price)), ['none', 'fee', 'unknown']);
});

test('filters: eval and funded consistency, each from its side of the column', () => {
  const price = (r) => r.price;
  const plans = [['55%'], ['None', '40%'], [null, '40%'], ['None', 'None'], ['40% (50% with add-on)', 'None']].map(([ev, fu]) => ({
    ...rows[1],
    key: `${ev ?? '—'} / ${fu ?? '—'}`,
    cells: { evalConsistency: ev ? { text: ev } : undefined, fundedConsistency: fu ? { text: fu } : undefined },
  }));
  assert.deepEqual(keys(filterRows(plans, { evalConsistency: 'with' }, price)), ['55% / —', '40% (50% with add-on) / None']);
  assert.deepEqual(keys(filterRows(plans, { evalConsistency: 'without' }, price)), ['None / 40%', 'None / None']);
  assert.deepEqual(keys(filterRows(plans, { fundedConsistency: 'with' }, price)), ['None / 40%', '— / 40%']);
  assert.deepEqual(keys(filterRows(plans, { fundedConsistency: 'without' }, price)), ['None / None', '40% (50% with add-on) / None']);
  assert.deepEqual(keys(filterRows(plans, { evalConsistency: 'without', fundedConsistency: 'without' }, price)), ['None / None']);
});

test('firstNumber reads the figure a word cell starts with', () => {
  assert.equal(firstNumber('2 minis or 20 micros'), 2);
  assert.equal(firstNumber('$1,250 / 1,000'), 1250);
  assert.equal(firstNumber('40% / None'), 40);
  assert.equal(firstNumber('None'), null);
  assert.equal(firstNumber(undefined), null);
});

test('the firm search ignores case, spaces and punctuation', () => {
  assert.equal(firmMatches('BluSky', 'blu sky'), true);
  assert.equal(firmMatches('E8 Markets', 'e8m'), true);
  assert.equal(firmMatches('Traders Launch', 'launch'), true);
  assert.equal(firmMatches('BluSky', ''), true);
  assert.equal(firmMatches('BluSky', 'vest'), false);
});

test('the firm search filters the plans with the other filters', () => {
  assert.deepEqual(keys(filterRows(rows, { firmQuery: 'BLU', size: 100000 }, (r) => r.price)), ['b100']);
  assert.deepEqual(keys(filterRows(rows, { firmQuery: 'nobody' }, (r) => r.price)), []);
});

test('any plans of any firm can be picked to compare, and unpicked', () => {
  const [v50, b100, b50] = rows;
  assert.deepEqual(keys(togglePick([b100], b50)), ['b100', 'b50']);
  assert.deepEqual(keys(togglePick([b100, b50], v50)), ['b100', 'b50', 'v50']);
  assert.deepEqual(keys(togglePick([b100, b50], b100)), ['b50']);
});

test('picked plans come first, even one the filters hide, and never twice', () => {
  const [v50, b100, b50] = rows;
  assert.deepEqual(keys(pickedFirst([v50], [b100, b50])), ['v50', 'b100', 'b50']);
  assert.deepEqual(keys(pickedFirst([b50], [b100, b50])), ['b50', 'b100']);
  assert.deepEqual(keys(pickedFirst([], [b100, b50])), ['b100', 'b50']);
});

test('suggestions: « trade » propose Tradeify et Trade copier, alphabétique, sans doublon', async () => {
  const { firmSuggestions } = await import('../lib/compare-order.mjs');
  assert.deepEqual(firmSuggestions(['Vest Markets', 'Tradeify', 'Tradeify', 'Traders Launch', 'E8 Markets'], 'trade'), ['Tradeify', 'Traders Launch']);
});

test('suggestions: « Tradei » ne propose que Tradeify ; vide ou nom déjà tapé en entier = rien', async () => {
  const { firmSuggestions } = await import('../lib/compare-order.mjs');
  const names = ['Tradeify', 'Traders Launch', 'Lucid Trading'];
  assert.deepEqual(firmSuggestions(names, 'Tradei'), ['Tradeify']);
  assert.deepEqual(firmSuggestions(names, ''), []);
  assert.deepEqual(firmSuggestions(names, '   '), []);
  assert.deepEqual(firmSuggestions(names, 'tradeify'), []);
  assert.deepEqual(firmSuggestions(names, 'zzz'), []);
});
