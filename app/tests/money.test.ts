import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatKsh, shillingsToMinor } from '../src/lib/money.ts';
import { instalmentState, nextPaymentMinor } from '../src/lib/schedule.ts';

test('shillings to cents', () => {
  assert.equal(shillingsToMinor('1,500'), 150000);
  assert.equal(shillingsToMinor('KSh 200'), 20000);
  assert.equal(shillingsToMinor('12.50'), null);
  assert.equal(shillingsToMinor('-5'), null);
  assert.equal(shillingsToMinor(''), null);
});

test('formats shillings', () => {
  assert.equal(formatKsh(4150000), 'KSh 41,500');
  assert.equal(formatKsh(null), '—');
  assert.equal(formatKsh(2228410), 'KSh 22,284.10');
  assert.equal(formatKsh(2228412), 'KSh 22,284.12');
  assert.equal(formatKsh(-150000), 'KSh -1,500');
});

const plan = [
  { id: 1, seq: 1, due_date: '2026-12-01', amount_minor: 1000000, paid_minor: 1000000 },
  { id: 2, seq: 2, due_date: '2026-12-08', amount_minor: 1000000, paid_minor: 400000 },
  { id: 3, seq: 3, due_date: '2026-12-15', amount_minor: 1000000, paid_minor: 0 },
  { id: 4, seq: 4, due_date: '2026-12-22', amount_minor: 1000000, paid_minor: 0 },
];

test('next payment covers arrears plus the next instalment', () => {
  // On 10 Dec instalment 2 is overdue (6,000 left) and 3 is next (10,000).
  assert.equal(nextPaymentMinor(plan, '2026-12-10'), 1600000);
  // On 5 Dec nothing is overdue; the next one is instalment 2.
  assert.equal(nextPaymentMinor(plan, '2026-12-05'), 600000);
});

test('instalment states', () => {
  assert.equal(instalmentState(plan[0], '2026-12-10'), 'paid');
  assert.equal(instalmentState(plan[1], '2026-12-10'), 'overdue');
  assert.equal(instalmentState(plan[1], '2026-12-05'), 'part');
  assert.equal(instalmentState(plan[2], '2026-12-10'), 'due');
});
