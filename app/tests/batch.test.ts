import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readMemberList } from '../src/lib/batch.ts';

test('reads a typed or WhatsApp list', () => {
  const rows = readMemberList(`1. Amina Juma 0722 111 222
2) Peter Otieno - +254733222333
[03/12, 10:20] Mary Wanjiku: Zainabu Ali, 0711-333-444
• Rehema Said 254 799 444 555`);
  assert.deepEqual(rows.map((r) => [r.name, r.phone, r.problem]), [
    ['Amina Juma', '254722111222', null],
    ['Peter Otieno', '254733222333', null],
    ['Zainabu Ali', '254711333444', null],
    ['Rehema Said', '254799444555', null],
  ]);
});

test('reads Excel rows and skips the header', () => {
  const rows = readMemberList('Name\tPhone\nHalima Said\t0712555666\nOmar Bakari\t0110 222 333');
  assert.deepEqual(rows.map((r) => [r.name, r.phone]), [['Halima Said', '254712555666'], ['Omar Bakari', '254110222333']]);
});

test('flags problems without dropping the line', () => {
  const rows = readMemberList('Grace Wambui\n0700 777 888\nAmina Juma 0722111222\nAmina J 0722 111 222');
  assert.deepEqual(rows.map((r) => r.problem), ['No phone number', 'No name', null, 'Listed twice']);
  assert.equal(rows[0].line, 1);
});
