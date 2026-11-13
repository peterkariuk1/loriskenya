import assert from "node:assert/strict";
import test from "node:test";
import { computeCartTotals, getDisplayPrice, getOfferForProduct } from "./pricing.js";

const now = new Date("2026-11-12T10:00:00Z");
const live = { startAt: new Date("2026-11-01"), endAt: new Date("2026-12-01"), paused: false };

const amber = { id: "a", name: "Amber", category: "Loris Perfumes", price: 2000 };
const breeze = { id: "b", name: "Breeze", category: "Loris Perfumes", price: 1500 };
const cedar = { id: "c", name: "Cedar", category: "Cologne", price: 999 };

const cut20 = { ...live, id: "cut", name: "Cut 20", type: "price_cut", targetType: "products", productIds: ["a"], params: { mode: "percent_off", value: 20 } };
const amount300 = { ...live, id: "amt", name: "300 off", type: "price_cut", targetType: "categories", categories: ["loris perfume"], params: { mode: "amount_off", value: 300 } };
const bundle = { ...live, id: "bun", name: "2 for 3000", type: "bundle", targetType: "categories", categories: ["Loris Perfumes", "Cologne"], params: { quantity: 2, bundlePrice: 3001 } };
const bogo = { ...live, id: "bogo", name: "Buy 2 get 1", type: "buy_get_free", targetType: "products", productIds: ["c"], params: { buyQty: 2, freeQty: 1, freeFrom: "same_product" } };
const pick = { ...live, id: "pick", name: "Pick one", type: "buy_get_free", targetType: "categories", categories: ["Loris Perfumes"], params: { buyQty: 1, freeQty: 1, freeFrom: "any_in_offer" } };

const sumLines = (result) => result.lines.reduce((sum, line) => sum + line.lineTotal, 0);

test("picks the offer that saves the customer the most", () => {
  assert.equal(getOfferForProduct(amber, [cut20, amount300], now).id, "cut"); // 400 > 300
  assert.equal(getOfferForProduct(breeze, [cut20, amount300], now).id, "amt");
  assert.equal(getOfferForProduct(amber, [{ ...cut20, paused: true }], now), null);
  assert.equal(getOfferForProduct(amber, [{ ...cut20, endAt: now }], now), null);
});

test("display price for a price cut", () => {
  const shown = getDisplayPrice(amber, [cut20], "50ml", now);
  assert.equal(shown.price, 1600);
  assert.equal(shown.regularPrice, 2000);
  assert.equal(shown.tag, "-20%");
  assert.equal(getDisplayPrice(breeze, [amount300], null, now).tag, "SALE");
  assert.equal(getDisplayPrice(amber, [bundle], null, now).price, 2000);
});

test("price cut lines", () => {
  const result = computeCartTotals([{ product: amber, quantity: 2 }, { product: cedar, quantity: 1 }], [cut20], now);
  assert.equal(result.total, 3200 + 999);
  assert.equal(result.totalSaved, 800);
  assert.deepEqual(
    result.lines.map(({ appliedPrice, offerId, isFree }) => ({ appliedPrice, offerId, isFree })),
    [{ appliedPrice: 1600, offerId: "cut", isFree: false }, { appliedPrice: 999, offerId: null, isFree: false }]
  );
});

test("bundle sets use the highest prices first and split in whole shillings", () => {
  // Units: 2000, 1500, 1500, 999, 999 -> sets [2000,1500] [1500,999], leftover 999.
  // The second set is cheaper than the bundle price at regular prices, so it stays regular.
  const result = computeCartTotals([
    { product: cedar, quantity: 2 },
    { product: amber, quantity: 1 },
    { product: breeze, quantity: 2 },
  ], [bundle], now);
  assert.equal(result.total, 3001 + 2499 + 999);
  assert.equal(sumLines(result), result.total);
  assert.ok(result.lines.every((line) => Number.isInteger(line.lineTotal)));
  assert.equal(result.totalSaved, 3500 - 3001);
  const amberLine = result.lines.find((line) => line.productId === "a");
  assert.equal(amberLine.lineTotal + result.lines.find((line) => line.productId === "b").lineTotal, 3001 + 1500);
  assert.equal(amberLine.lineTotal, Math.floor((3001 * 2000) / 3500));
  assert.equal(result.offersApplied[0].offerId, "bun");
});

test("bundle is skipped when the set would cost more", () => {
  const result = computeCartTotals([{ product: cedar, quantity: 2 }], [bundle], now); // 1998 < 3001
  assert.equal(result.total, 1998);
  assert.equal(result.lines[0].offerId, null);
});

test("same-product free units are added on top", () => {
  const result = computeCartTotals([{ product: cedar, quantity: 5 }], [bogo], now);
  assert.equal(result.lines.length, 2);
  assert.deepEqual(
    { quantity: result.lines[1].quantity, isFree: result.lines[1].isFree, lineTotal: result.lines[1].lineTotal },
    { quantity: 2, isFree: true, lineTotal: 0 }
  );
  assert.equal(result.total, 4995);
  assert.equal(result.totalSaved, 1998);
});

test("free item picked from the offer, capped at the entitlement", () => {
  const lines = [
    { product: amber, quantity: 1 },
    { key: "free-b", product: breeze, quantity: 2, freeFor: "pick" },
  ];
  const result = computeCartTotals(lines, [pick], now);
  assert.equal(result.total, 2000);
  assert.equal(result.lines[1].quantity, 1);
  assert.equal(result.lines[1].isFree, true);
  assert.deepEqual(result.rejectedFreeChoices.map((item) => item.reason), ["not_entitled"]);

  const pending = computeCartTotals([{ product: amber, quantity: 2 }], [pick], now);
  assert.equal(pending.pendingFreeChoices[0].count, 2);

  const orphan = computeCartTotals([{ key: "free-b", product: breeze, quantity: 1, freeFor: "pick" }], [pick], now);
  assert.equal(orphan.lines.length, 0);
  assert.equal(orphan.rejectedFreeChoices[0].reason, "offer_not_applied");
});
