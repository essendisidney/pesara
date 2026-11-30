import assert from 'node:assert/strict';
import { test } from 'node:test';

import { summarise } from '../src/lib/financing-summary.ts';
import { isValidPin } from '../src/lib/pin-rules.ts';

test('PIN rules', () => {
  for (const ok of ['2580', '1357', '4071', '9912']) assert.equal(isValidPin(ok), true, ok);
  for (const bad of ['1234', '4321', '0000', '7777', '123', '12a4', '12345', '6789']) assert.equal(isValidPin(bad), false, bad);
});

test('balance summary across two open requests', () => {
  const reqs = [
    { id: 'a', status: 'delivered', sale_price_minor: 4150000, paid_minor: 1383300 },
    { id: 'b', status: 'supplier_paid', sale_price_minor: 1000000, paid_minor: 0 },
    { id: 'c', status: 'completed', sale_price_minor: 500000, paid_minor: 500000 },
  ] as never;
  const inst = [
    { id: 1, request_id: 'a', seq: 1, due_date: '2026-12-06', amount_minor: 1383300, paid_minor: 1383300 },
    { id: 2, request_id: 'a', seq: 2, due_date: '2026-12-13', amount_minor: 1383300, paid_minor: 0 },
    { id: 3, request_id: 'b', seq: 1, due_date: '2026-12-10', amount_minor: 250000, paid_minor: 0 },
  ] as never;
  const s = summarise(reqs, inst, '2026-12-08');
  assert.equal(s.owedMinor, 4150000 - 1383300 + 1000000);
  assert.equal(s.totalMinor, 5150000);
  // The soonest due payment across all products is shown first.
  assert.deepEqual(s.next, { amountMinor: 250000, dueDate: '2026-12-10', requestId: 'b', overdue: false });
});
