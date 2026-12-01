import { test } from 'node:test';
import assert from 'node:assert/strict';
import writeExcelFile from 'write-excel-file/universal';

import { toSheet } from '../src/lib/sheet.ts';

test('sheet: header row then values, numbers stay numbers', () => {
  const s = toSheet([{ Name: 'Khadija', 'Owed (KSh)': 4760, Receipt: null }]);
  assert.deepEqual(s[0].map((c) => c?.value), ['Name', 'Owed (KSh)', 'Receipt']);
  assert.equal(s[1][1]?.value, 4760);
  assert.equal(s[1][1]?.type, Number);
  assert.equal(s[1][2], null);
});

test('sheet: empty list still makes a valid sheet', () => {
  assert.equal(toSheet([])[0][0]?.value, 'No rows yet');
});

test('workbook: two sheets write to an xlsx blob', async () => {
  const blob = await writeExcelFile([
    { data: toSheet([{ A: 1 }]) as never, sheet: 'One' },
    { data: toSheet([{ B: 'x' }]) as never, sheet: 'Two' },
  ]).toBlob();
  assert.ok(blob.size > 1000);
});
