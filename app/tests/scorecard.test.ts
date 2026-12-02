import { test } from 'node:test';
import assert from 'node:assert/strict';

import { highIsGood, lowIsGood, ratio } from '../src/lib/scorecard.ts';

test('ratio is null when there is nothing to measure', () => {
  assert.equal(ratio(5, 0), null);
  assert.equal(ratio(5, 100), 5);
});

test('PAR lights: lower is better', () => {
  assert.equal(lowIsGood(null, 5, 10), 'none');
  assert.equal(lowIsGood(0, 5, 10), 'good');
  assert.equal(lowIsGood(5, 5, 10), 'good');
  assert.equal(lowIsGood(7.5, 5, 10), 'warn');
  assert.equal(lowIsGood(12, 5, 10), 'bad');
});

test('collection lights: higher is better', () => {
  assert.equal(highIsGood(null, 95, 90), 'none');
  assert.equal(highIsGood(98, 95, 90), 'good');
  assert.equal(highIsGood(92, 95, 90), 'warn');
  assert.equal(highIsGood(80, 95, 90), 'bad');
});
