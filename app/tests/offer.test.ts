import assert from 'node:assert/strict';
import { test } from 'node:test';

import { offerNumbers, savingsLimit } from '../src/lib/offer.ts';

const duka30 = { deposit_bps: 1500, markup_bps: 1200, weeks: 4 };
const duka14 = { deposit_bps: 1500, markup_bps: 1000, weeks: 2 };
const qard = { deposit_bps: 0, markup_bps: 0, weeks: 12 };

test("Mary's pilot: 20,000 over 30 days", () => {
  const o = offerNumbers(2_000_000, duka30);
  assert.deepEqual(o, { cost: 2_000_000, deposit: 300_000, financed: 1_700_000, markup: 204_000, owed: 1_904_000, weekly: 476_000 });
});

test('Model 1: 20,000 over 14 days', () => {
  const o = offerNumbers(2_000_000, duka14);
  assert.equal(o.markup, 170_000);
  assert.equal(o.owed, 1_870_000);
  assert.equal(o.weekly, 935_000);
});

test('Model 3: 100,000 over 30 days', () => {
  const o = offerNumbers(10_000_000, duka30);
  assert.equal(o.deposit, 1_500_000);
  assert.equal(o.markup, 1_020_000);
  assert.equal(o.owed, 9_520_000);
});

test('Qard Hasan: no deposit, no markup, about 1,667 a week', () => {
  const o = offerNumbers(2_000_000, qard);
  assert.equal(o.owed, 2_000_000);
  assert.equal(o.weekly, 166_700);
});

test('5x savings', () => {
  assert.equal(savingsLimit(200_000, 5), 1_000_000);
  assert.equal(savingsLimit(200_000, 0), Infinity);
});
