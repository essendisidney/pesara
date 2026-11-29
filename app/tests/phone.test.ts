import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatKenyanPhone, normalizeKenyanPhone } from '../src/lib/phone.ts';

test('normalises the common ways Kenyans write a number', () => {
  for (const input of ['0722210711', '0722 210 711', '+254722210711', '254722210711', '722210711']) {
    assert.equal(normalizeKenyanPhone(input), '254722210711');
  }
  assert.equal(normalizeKenyanPhone('0110 123 456'), '254110123456');
});

test('rejects numbers that are not Kenyan mobiles', () => {
  for (const input of ['', '12345', '0202345678', '07222107111', '+255722210711']) {
    assert.equal(normalizeKenyanPhone(input), null);
  }
});

test('formats for display', () => {
  assert.equal(formatKenyanPhone('254722210711'), '0722 210 711');
});
