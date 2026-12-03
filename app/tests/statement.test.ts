import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readAmount, readDate, readStatement } from '../src/lib/statement.ts';

test('reads Kenyan dates', () => {
  assert.equal(readDate('03/12/2026'), '2026-12-03');
  assert.equal(readDate('3-Dec-2026'), '2026-12-03');
  assert.equal(readDate('03 Dec 26'), '2026-12-03');
  assert.equal(readDate('2026-12-03 10:22'), '2026-12-03');
  assert.equal(readDate('Opening balance'), null);
});

test('reads amounts', () => {
  assert.equal(readAmount('12,500.00'), 1250000);
  assert.equal(readAmount('(500.00)'), -50000);
  assert.equal(readAmount(''), 0);
  assert.equal(readAmount('-'), 0);
  assert.equal(readAmount('abc'), null);
});

test('reads a statement pasted from Excel, any column order', () => {
  const t = [
    'KCB BANK KENYA\tStatement',
    'Transaction Date\tValue Date\tNarrative\tReference\tMoney Out\tMoney In\tLedger Balance',
    '01/12/2026\t01/12/2026\tOpening balance\t\t\t\t100,000.00',
    '03/12/2026\t03/12/2026\tMPESA C2B 522533 UL3QJ4VAWW JULIUS\tUL3QJ4VAWW\t\t3,850.00\t103,850.00',
    '03/12/2026\t03/12/2026\tFT TO A/C 0**1601\tBAFKAFCBBVCF16\t15,000.00\t\t88,850.00',
  ].join('\n');
  const r = readStatement(t);
  assert.equal(r.error, null);
  assert.equal(r.lines.length, 2);
  assert.deepEqual(r.lines[0], { date: '2026-12-03', description: 'MPESA C2B 522533 UL3QJ4VAWW JULIUS', ref: 'UL3QJ4VAWW', in_minor: 385000, out_minor: 0, balance_minor: 10385000 });
  assert.equal(r.lines[1].out_minor, 1500000);
  assert.equal(r.skipped, 1);
});

test('reads a CSV with one signed amount column and quotes', () => {
  const t = 'Date,Description,Amount,Balance\n"3 Dec 2026","Ledger fee, monthly",-50.00,"88,800.00"\n"4 Dec 2026","Deposit",1000,"89,800.00"';
  const r = readStatement(t);
  assert.deepEqual(r.lines.map((l) => [l.description, l.in_minor, l.out_minor]), [['Ledger fee, monthly', 0, 5000], ['Deposit', 100000, 0]]);
});

test('says what is wrong when there are no headings', () => {
  assert.match(readStatement('hello\nworld').error ?? '', /heading/);
});
