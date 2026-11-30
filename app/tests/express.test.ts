import assert from 'node:assert/strict';
import { test } from 'node:test';

import { expressQuote } from '../src/lib/express.ts';

test('KSh 15,000 on 30 days matches the database', () => {
  const q = expressQuote(1500000, 'duka_30');
  assert.equal(q.deposit, 225000);
  assert.equal(q.markup, 153000);
  assert.equal(q.price, 1428000);
  assert.deepEqual(q.weekly, [357000, 357000, 357000, 357000]);
});

test('14 days splits leftover shillings into the first payment', () => {
  const q = expressQuote(1500000, 'duka_14');
  assert.equal(q.price, 1402500);
  assert.deepEqual(q.weekly, [701300, 701200]);
});
