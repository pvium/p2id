import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REF_MAX_BYTES, RefError, ZERO_REF, asRef, isRef, isTextRef, refBytes, refFromString, refToString, toRef } from '../src/ref.js';

test('toRef right-pads a memo to 32 bytes (the encodeBytes32String layout) and refToString reads it back', () => {
  const ref = toRef('May Salary');
  assert.equal(ref, '0x4d617920536' + '16c617279' + '00'.repeat(22));
  assert.equal(ref.length, 66);
  assert.equal(refToString(ref), 'May Salary');
  assert.equal(refFromString('May Salary'), ref);
  assert.equal(refToString(refBytes(ref)), 'May Salary');
});

test('a memo may use all 31 bytes; 32 bytes throws', () => {
  const max = 'a'.repeat(REF_MAX_BYTES);
  assert.equal(refToString(toRef(max)), max);
  assert.throws(() => toRef('a'.repeat(32)), RefError);
  assert.throws(() => toRef('a'.repeat(32)), /at most 31 \(1 too many\)/);
});

test('length is counted in UTF-8 bytes, not characters', () => {
  const naira = '₦'.repeat(10); // 30 bytes
  assert.equal(refToString(toRef(naira)), naira);
  assert.throws(() => toRef('₦'.repeat(11)), /33 bytes/);
});

test('empty memos and control characters are rejected', () => {
  assert.throws(() => toRef(''), RefError);
  assert.throws(() => toRef('   '), RefError);
  assert.throws(() => toRef('line\nbreak'), RefError);
});

test('zero refs, hashes and nonces stay hex', () => {
  assert.equal(refToString(ZERO_REF), null);
  assert.equal(refToString(null), null);
  assert.equal(refToString(undefined), null);
  assert.equal(refToString('0x' + 'ab'.repeat(32)), null); // 32 non-zero bytes: no terminator
  assert.equal(refToString('0x4869' + '00' + 'ab'.repeat(29)), null); // "Hi", then data after the zero
  assert.equal(refToString('0x00' + '41'.repeat(31)), null); // leading zero byte
  assert.equal(refToString('0xff' + '00'.repeat(31)), null); // invalid UTF-8
  assert.equal(refToString('0x1234'), null); // not 32 bytes
  assert.equal(isTextRef('0x' + 'ab'.repeat(32)), false);
  assert.equal(isTextRef(toRef('INV-2026-0045')), true);
});

test('hex without 0x and uppercase hex decode too; asRef normalises, isRef validates', () => {
  const ref = toRef('Q2 retainer');
  assert.equal(refToString(ref.slice(2).toUpperCase()), 'Q2 retainer');
  assert.equal(asRef(ref.slice(2).toUpperCase()), ref);
  assert.equal(asRef(refBytes(ref)!), ref);
  assert.equal(isRef(ref), true);
  assert.equal(isRef('0x12'), false);
  assert.throws(() => asRef('0x12'), /32 bytes/);
});
