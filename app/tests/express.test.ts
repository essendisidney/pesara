import assert from 'node:assert/strict';
import { test } from 'node:test';

import { expressQuote, processingFee } from '../src/lib/express.ts';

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

test('processing fee bands match the database (on the amount after the deposit)', () => {
  assert.equal(processingFee(425000), 50000);   // 5,000 order: 4,250 after deposit
  assert.equal(processingFee(500000), 50000);   // exactly 5,000
  assert.equal(processingFee(850000), 100000);  // 10,000 order
  assert.equal(processingFee(1700000), 150000); // 20,000 order
  assert.equal(processingFee(7000100), 500000); // above 70,000
});
