import test from "node:test";
import assert from "node:assert/strict";
import { planShopStockDelta, planShopStockSet, planShopTransfer, planStockReconciliation } from "./stockAggregate.js";

test("add, remove, correction, and sale deltas use the current aggregate and shop quantity", () => {
  assert.equal(planShopStockDelta({ productId: "p", shopId: "s", productTotal: 4, shopQuantity: 2, delta: 3 }).nextProductTotal, 7);
  assert.equal(planShopStockDelta({ productId: "p", shopId: "s", productTotal: 4, shopQuantity: 2, delta: -1 }).nextShopQuantity, 1);
  assert.equal(planShopStockDelta({ productId: "p", shopId: "s", productTotal: 4, shopQuantity: 2, delta: -2 }).inStock, true);
  assert.equal(planShopStockDelta({ productId: "p", shopId: "s", productTotal: 1, shopQuantity: 1, delta: -1 }).inStock, false);
  assert.equal(planShopStockDelta({ productId: "p", shopId: "s", productTotal: 0, shopQuantity: 0, delta: 1 }).inStock, true);
});

test("transfer changes both shops while leaving the product total outside the plan", () => {
  assert.deepEqual(planShopTransfer({ sourceQuantity: 8, destinationQuantity: 2, quantity: 5 }), { sourceAfter: 3, destinationAfter: 7 });
});

test("many shop quantities can be applied sequentially to one aggregate", () => {
  const deltas = [2, 4, 1, 8];
  const total = deltas.reduce((sum, quantity) => planShopStockDelta({
    productId: "p", shopId: "s", productTotal: sum, shopQuantity: 0, delta: quantity,
  }).nextProductTotal, 0);
  assert.equal(total, 15);
});

test("negative stock and over-selling are rejected", () => {
  assert.throws(() => planShopStockDelta({ productId: "p", shopId: "s", productTotal: 2, shopQuantity: 1, delta: -2 }));
  assert.throws(() => planShopStockDelta({ productId: "p", shopId: "s", productTotal: 0, shopQuantity: 0, delta: -1 }));
  assert.throws(() => planShopTransfer({ sourceQuantity: 2, destinationQuantity: 0, quantity: 3 }));
});

test("retries with the same observed state and delta compute the same result", () => {
  const input = { productId: "p", shopId: "s", productTotal: 9, shopQuantity: 3, delta: -1 };
  assert.deepEqual(planShopStockDelta(input), planShopStockDelta(input));
});

test("set correction calculates a delta and an already-applied operation is idempotent", () => {
  assert.equal(planShopStockSet({ productId: "p", shopId: "s", productTotal: 8, shopQuantity: 3, targetQuantity: 6 }).nextProductTotal, 11);
  const retry = planShopStockDelta({ productId: "p", shopId: "s", productTotal: 5, shopQuantity: 2, delta: -2, operationId: "op1", lastOperationId: "op1" });
  assert.equal(retry.alreadyApplied, true);
  assert.equal(retry.nextProductTotal, 5);
});

test("reconciliation sums shops, reports zero-stock products and orphans, and batches mismatches", () => {
  const result = planStockReconciliation([
    { id: "p1", stockQuantity: 4, inStock: true },
    { id: "p2", stockQuantity: 2, inStock: true },
    { id: "p3", stockQuantity: 0, inStock: false },
  ], [
    { id: "s1__p1", productId: "p1", shopId: "s1", quantity: 2 },
    { id: "s2__p1", productId: "p1", shopId: "s2", quantity: 3 },
    { id: "s1__orphan", productId: "gone", shopId: "s1", quantity: 8 },
  ], 1);
  assert.deepEqual(result.mismatches.map(({ product, computedTotal, computedInStock }) => [product.id, computedTotal, computedInStock]), [
    ["p1", 5, true], ["p2", 0, false],
  ]);
  assert.equal(result.orphans.length, 1);
  assert.equal(result.batches.length, 2);
});
