import assert from "node:assert/strict";
import test from "node:test";
import { planShopStockInitialization } from "./shopStockInitialization.js";

const shop = { id: "cbd", name: "CBD" };

test("plans one stock document and movement for each valid product", () => {
  const plan = planShopStockInitialization({
    products: [
      { id: "p1", name: "Amber", stockQuantity: 4 },
      { id: "p2", name: "Musk", stockQuantity: 0 },
    ],
    shop,
  });

  assert.equal(plan.totalProducts, 2);
  assert.equal(plan.totalUnits, 4);
  assert.equal(plan.writeCount, 4);
  assert.deepEqual(plan.creates.map(({ stockId, quantity }) => [stockId, quantity]), [
    ["cbd__p1", 4],
    ["cbd__p2", 0],
  ]);
  assert.deepEqual(plan.skips, []);
  assert.equal(plan.batches[0].writeCount, 4);
});

test("treats missing, non-numeric, negative, fractional and string quantities as zero", () => {
  const plan = planShopStockInitialization({
    products: [
      { id: "missing", name: "Missing" },
      { id: "text", name: "Text", stockQuantity: "8" },
      { id: "negative", name: "Negative", stockQuantity: -2 },
      { id: "fraction", name: "Fraction", stockQuantity: 1.5 },
      { id: "nan", name: "NaN", stockQuantity: Number.NaN },
    ],
    shop,
  });

  assert.deepEqual(plan.creates.map((item) => item.quantity), [0, 0, 0, 0, 0]);
  assert.deepEqual(plan.invalidQuantities.map((item) => item.productId), [
    "missing", "text", "negative", "fraction", "nan",
  ]);
  assert.equal(plan.totalUnits, 0);
});

test("skips existing stock documents without overwriting them", () => {
  const plan = planShopStockInitialization({
    products: [
      { id: "existing", name: "Existing", stockQuantity: 7 },
      { id: "new", name: "New", stockQuantity: 3 },
    ],
    existingStockDocumentIds: ["cbd__existing"],
    shop,
  });

  assert.deepEqual(plan.skips.map((item) => item.productId), ["existing"]);
  assert.deepEqual(plan.creates.map((item) => item.productId), ["new"]);
  assert.equal(plan.writeCount, 2);
  assert.equal(plan.totalUnits, 3);
});

test("empty product lists produce no writes or batches", () => {
  const plan = planShopStockInitialization({ products: [], shop });

  assert.equal(plan.totalProducts, 0);
  assert.equal(plan.totalUnits, 0);
  assert.equal(plan.writeCount, 0);
  assert.deepEqual(plan.batches, []);
});

test("splits batches to remain below the Firestore rule access-call budget", () => {
  const products = Array.from({ length: 401 }, (_, index) => ({
    id: `p${index}`,
    name: `Product ${index}`,
    stockQuantity: 1,
  }));
  const plan = planShopStockInitialization({ products, shop });

  assert.deepEqual(plan.batches.slice(0, 2).map((batch) => batch.products.length), [5, 5]);
  assert.equal(plan.batches[plan.batches.length - 1].products.length, 1);
  assert.ok(plan.batches.every((batch) => batch.writeCount <= 10));
  assert.ok(plan.batches.every((batch) => batch.estimatedRuleAccessCalls <= 17));
  assert.equal(plan.writeCount, 802);
});

test("planning the same products again after initialization creates nothing", () => {
  const products = [
    { id: "p1", name: "Amber", stockQuantity: 4 },
    { id: "p2", name: "Musk", stockQuantity: 0 },
  ];
  const firstPlan = planShopStockInitialization({ products, shop });
  const rerun = planShopStockInitialization({
    products,
    existingStockDocumentIds: firstPlan.creates.map((item) => item.stockId),
    shop,
  });

  assert.equal(rerun.creates.length, 0);
  assert.equal(rerun.writeCount, 0);
  assert.equal(rerun.totalUnits, 0);
  assert.equal(rerun.skips.length, 2);
});
