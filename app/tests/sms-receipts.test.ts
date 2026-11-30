import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseReceipts } from '../src/lib/sms-receipts.ts';

test('reads a KCB receipt', () => {
  const r = parseReceipts('Ksh 2000.00 received in a/c PESARA LIMITED 135***8931 on 30/11/2026 09:03 AM. M-PESA Ref UKU754JAHB. To reverse, forward this SMS to 16120');
  assert.deepEqual(r.map(({ raw: _, ...x }) => x), [{ mpesa_ref: 'UKU754JAHB', amount_minor: 200000, account: 'kcb' }]);
});

test('reads M-Pesa and GAB messages pasted together', () => {
  const text = `UKI022KYBQ Confirmed. Ksh3,000.00 sent to GAB COLLECT for account 711920 on 18/11/26 at 5:17 PM New M-PESA balance is Ksh463.99. Transaction cost, Ksh25.00.
UKI022ME3E Confirmed. Ksh600.00 sent to GAB COLLECT for account 711920 on 18/11/26 at 9:29 PM New M-PESA balance is Ksh1,653.99.
Dear godwin wasenye, You have successfully sent KES 600.00 to GAB Account in favor of JAMEIYAH DIGITAL LIMITED on 19-11-2026 at 18:55:55. MPESA Ref. UKJ022Q18E.
Dear godwin wasenye, You have successfully sent KES 2600.00 to GAB Account in favor of JAMEIYAH DIGITAL LIMITED on 21-11-2026 at 09:19:44. MPESA Ref. UKL022WZD6.`;
  const r = parseReceipts(text);
  assert.deepEqual(r.map((x) => [x.mpesa_ref, x.amount_minor, x.account]), [
    ['UKI022KYBQ', 300000, 'gab'],
    ['UKI022ME3E', 60000, 'gab'],
    ['UKJ022Q18E', 60000, 'gab'],
    ['UKL022WZD6', 260000, 'gab'],
  ]);
});

test('ignores text without a code and de-duplicates', () => {
  const sms = 'Ksh 100.00 received in a/c PESARA LIMITED. M-PESA Ref UKU754JCOU.';
  assert.equal(parseReceipts(`hello\n\n${sms}\n\n${sms}`).length, 1);
  assert.equal(parseReceipts('Sawa hii na follow up').length, 0);
});
