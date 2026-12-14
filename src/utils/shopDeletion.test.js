import test from "node:test";
import assert from "node:assert/strict";
import {
  createShopDeletionPlan,
  getPendingShopClosureItems,
  isShopClosureResumable,
} from "./shopDeletion.js";

const sourceShop = { id: "west", name: "Westlands", active: true, isMain: false };
const destinationShop = { id: "cbd", name: "CBD", active: true, isMain: true };
const stockRows = [
  { id: "west__p1", shopId: "west", productId: "p1", quantity: 5 },
  { id: "cbd__p1", shopId: "cbd", productId: "p1", quantity: 2 },
];
const products = [{ id: "p1", name: "Rose", stockQuantity: 12 }];

test("plans permanent removal with product total reduction", () => {
  const plan = createShopDeletionPlan({
    shop: sourceShop,
    option: "remove",
    stockRows,
    products,
  });

  assert.equal(plan.totalProducts, 1);
  assert.equal(plan.totalUnits, 5);
  assert.deepEqual(
    [plan.products[0].sourceBefore, plan.products[0].sourceAfter, plan.products[0].productTotalAfter],
    [5, 0, 7],
  );
});

test("plans transfers with destination increase and unchanged product totals", () => {
  const plan = createShopDeletionPlan({
    shop: sourceShop,
    option: "transfer",
    destinationShop,
    stockRows,
    products,
  });

  assert.deepEqual(
    [plan.products[0].sourceAfter, plan.products[0].destinationBefore, plan.products[0].destinationAfter],
    [0, 2, 7],
  );
  assert.equal(plan.products[0].productTotalAfter, 12);
});

test("blocks main-shop deletion and invalid transfer destinations", () => {
  assert.throws(() => createShopDeletionPlan({
    shop: { ...sourceShop, isMain: true }, option: "remove", stockRows, products,
  }), /main shop cannot be deleted/i);
  assert.throws(() => createShopDeletionPlan({
    shop: sourceShop, option: "transfer", destinationShop: sourceShop, stockRows, products,
  }), /different active destination/i);
  assert.throws(() => createShopDeletionPlan({
    shop: sourceShop, option: "transfer", destinationShop: { ...destinationShop, active: false }, stockRows, products,
  }), /different active destination/i);
});

test("identifies pending work and keeps incomplete closures resumable", () => {
  assert.deepEqual(
    getPendingShopClosureItems([{ id: "a", status: "processed" }, { id: "b", status: "pending" }])
      .map((item) => item.id),
    ["b"],
  );
  assert.equal(isShopClosureResumable({ phase: "preparing" }), true);
  assert.equal(isShopClosureResumable({ phase: "finalizing" }), true);
  assert.equal(isShopClosureResumable({ phase: "complete" }), false);
});

test("allows an empty shop plan and rejects duplicate destination stock rows", () => {
  const emptyPlan = createShopDeletionPlan({
    shop: sourceShop,
    option: "transfer",
    destinationShop,
    stockRows: [],
    products: [],
  });
  assert.equal(emptyPlan.totalProducts, 0);
  assert.equal(emptyPlan.totalUnits, 0);

  assert.throws(() => createShopDeletionPlan({
    shop: sourceShop,
    option: "transfer",
    destinationShop,
    stockRows: [
      ...stockRows,
      { id: "cbd__p1_duplicate", shopId: "cbd", productId: "p1", quantity: 3 },
    ],
    products,
  }), /duplicate stock records/i);
});

test("rejects fractional, negative, and unsafe stock quantities", () => {
  for (const quantity of [1.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => createShopDeletionPlan({
      shop: sourceShop,
      option: "remove",
      stockRows: [{ id: "west__p1", shopId: "west", productId: "p1", quantity }],
      products,
    }), /invalid product or quantity/i);
  }
});

test("rejects stock that exceeds public totals or aggregate safe quantities", () => {
  assert.throws(() => createShopDeletionPlan({
    shop: sourceShop,
    option: "transfer",
    destinationShop,
    stockRows: [{ shopId: "west", productId: "p1", quantity: 13 }],
    products: [{ id: "p1", name: "Rose", stockQuantity: 12 }],
  }), /public stock total .* lower than this shop's stock/i);

  assert.throws(() => createShopDeletionPlan({
    shop: sourceShop,
    option: "remove",
    stockRows: [
      { shopId: "west", productId: "p1", quantity: Number.MAX_SAFE_INTEGER },
      { shopId: "west", productId: "p2", quantity: Number.MAX_SAFE_INTEGER },
    ],
    products: [
      { id: "p1", stockQuantity: Number.MAX_SAFE_INTEGER },
      { id: "p2", stockQuantity: Number.MAX_SAFE_INTEGER },
    ],
  }), /supported quantity range/i);
});
