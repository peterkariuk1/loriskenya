import test from "node:test";
import assert from "node:assert/strict";
import { getStockLabel, isProductAvailable } from "./inventory.js";

test("product availability follows aggregate quantity and a consistent inStock flag", () => {
  assert.equal(isProductAvailable({ stockQuantity: 0, inStock: true }), false);
  assert.equal(isProductAvailable({ stockQuantity: 1, inStock: true }), true);
  assert.equal(isProductAvailable({ stockQuantity: 1, inStock: false }), false);
  assert.equal(getStockLabel({ stockQuantity: 0, inStock: false }), "Out of Stock");
  assert.equal(getStockLabel({ stockQuantity: 1, inStock: true }), "In Stock");
});
