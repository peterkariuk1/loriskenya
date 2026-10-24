import assert from 'node:assert/strict';
import test from 'node:test';
import { getReceiptGreeting, getSaleDiscountAmount, isWalkInName, parseCashDiscount } from './receipt.js';

test('uses a generic greeting for walk-in labels', () => {
  ['Walk-in', 'walk in', 'walkin', 'walk-in customer'].forEach((name) => {
    assert.equal(isWalkInName(name), true);
    assert.equal(getReceiptGreeting(name), 'Hello,');
  });
});

test('uses only the first name for registered customers', () => {
  assert.equal(getReceiptGreeting('Jane Wanjiku'), 'Hello Jane,');
  assert.equal(getReceiptGreeting(''), 'Hello,');
});

test('accepts whole-shilling cash discounts up to the subtotal', () => {
  assert.deepEqual(parseCashDiscount('', 5000), { amount: 0, error: '' });
  assert.deepEqual(parseCashDiscount('500', 5000), { amount: 500, error: '' });
  assert.deepEqual(parseCashDiscount('5000', 5000), { amount: 5000, error: '' });
  ['5001', '12.5', '-3', 'abc'].forEach((value) => {
    assert.equal(parseCashDiscount(value, 5000).amount, 0);
    assert.notEqual(parseCashDiscount(value, 5000).error, '');
  });
});

test('reads discount amounts from new and legacy percentage sales', () => {
  assert.equal(getSaleDiscountAmount({ subtotal: 4000, discount: 300 }), 300);
  assert.equal(getSaleDiscountAmount({ subtotal: 4000, discount: 400, discountPercent: 10 }), 400);
  assert.equal(getSaleDiscountAmount({ subtotal: 4000, discountPercent: 10 }), 400);
  assert.equal(getSaleDiscountAmount({ subtotal: 4000 }), 0);
});
