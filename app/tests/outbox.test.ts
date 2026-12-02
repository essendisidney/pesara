import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alreadyDone, isNetworkError } from '../src/lib/outbox-rules.ts';

test('no signal is kept for later', () => {
  assert.equal(isNetworkError({ message: 'TypeError: Failed to fetch' }), true);
  assert.equal(isNetworkError({ message: 'Network request failed' }), true);
  assert.equal(isNetworkError({ message: 'Load failed' }), true);
});

test('a refusal from Pesara is not mistaken for no signal', () => {
  assert.equal(isNetworkError({ message: 'The M-Pesa reference UKU754JAHB has already been used' }), false);
  assert.equal(isNetworkError({ message: 'Only field officers can send collections' }), false);
  assert.equal(isNetworkError(null), false);
});

test('a retry refused because the first try went through counts as sent', () => {
  assert.equal(alreadyDone('submit_collection', 1, 'The M-Pesa reference UKU754JAHB has already been used'), true);
  assert.equal(alreadyDone('officer_new_client', 2, 'This client already has an order waiting'), true);
});

test('the same refusal on the first try is a real problem for the officer', () => {
  assert.equal(alreadyDone('submit_collection', 0, 'The M-Pesa reference UKU754JAHB has already been used'), false);
  assert.equal(alreadyDone('submit_collection', 1, 'The members add up to KSh 600 but the payments add up to KSh 500'), false);
});
