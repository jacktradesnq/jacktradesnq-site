import test from 'node:test';
import assert from 'node:assert/strict';
import { filterGaps } from './lib/filter-gaps.mjs';

const plan = (program, size, { steps = '1-Step', evalText, dailyLoss = 'without' } = {}) => ({
  firmId: 'f',
  firmName: 'Firm',
  program,
  size,
  steps,
  dailyLoss,
  lossType: 'EOD',
  cells: {
    activation: { text: 'None', sort: 0 },
    fundedConsistency: { text: '40%' },
    ...(evalText ? { evalConsistency: { text: evalText } } : {}),
  },
});

test('a plan with an empty cell is reported once per program, with its sizes', () => {
  const rows = [plan('Pro', 50000), plan('Pro', 100000), plan('Flex', 50000, { evalText: '50%' })];
  assert.deepEqual(filterGaps(rows, 'futures'), ['Firm Pro : eval consistency (50K, 100K)']);
});

test('« None » is a value, and an instant account has no evaluation to report', () => {
  const rows = [plan('Pro', 50000, { evalText: 'None' }), plan('Direct', 50000, { steps: 'Instant' })];
  assert.deepEqual(filterGaps(rows, 'futures'), []);
});

test('a plan with no max loss type is reported', () => {
  const rows = [{ ...plan('Pro', 50000, { evalText: 'None' }), lossType: null }];
  assert.deepEqual(filterGaps(rows, 'futures'), ['Firm Pro : max loss type (50K)']);
});

test('perps have no activation fee nor consistency filter', () => {
  const rows = [plan('One', 10000, { dailyLoss: null })];
  assert.deepEqual(filterGaps(rows, 'perps'), ['Firm One : daily loss limit (10K)']);
});
