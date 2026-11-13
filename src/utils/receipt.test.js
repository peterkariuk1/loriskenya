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

test('receipt items: unchanged for older sales, offer details for new ones', async () => {
  const { formatReceiptItems, getReceiptOfferLine } = await import('./receipt.js');
  const legacy = { items: [{ name: 'Oud Touch', quantity: 2, price: 1500 }], subtotal: 3000, total: 3000 };
  assert.equal(formatReceiptItems(legacy), 'Oud Touch x2');
  assert.equal(getReceiptOfferLine(legacy), '');
  const sale = {
    offerSavings: 2400,
    items: [
      { name: 'Amber', quantity: 2, saved: 400, offerName: 'November Sale' },
      { name: 'Cedar', quantity: 1, isFree: true, offerName: 'Buy 2 get 1', saved: 999 },
      { name: 'Breeze', quantity: 1, saved: 0, offerName: null },
    ],
  };
  assert.equal(formatReceiptItems(sale), 'Amber x2 (November Sale, saved KSh 400), Cedar x1 FREE (Buy 2 get 1), Breeze x1');
  assert.equal(getReceiptOfferLine(sale), '\nOffer savings: KSh 2,400');
});
