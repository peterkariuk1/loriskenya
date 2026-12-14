import assert from "node:assert/strict";
import test from "node:test";
import { buildInventoryViewProducts, buildShopStockBreakdown } from "./shopInventory.js";

const products = [
  { id: "p1", name: "Amber", stockQuantity: 19, inStock: true },
  { id: "p2", name: "Cedar", stockQuantity: 8, inStock: true },
];

test("shop admins see only assigned-shop stock and missing records mean zero", () => {
  const view = buildInventoryViewProducts(products, [
    { shopId: "annex", productId: "p1", quantity: 3 },
    { shopId: "other", productId: "p2", quantity: 7 },
  ], {
    actor: { profile: { role: "admin", shopId: "annex" }, shop: { id: "annex" } },
  });

  assert.deepEqual(view.map(({ stockQuantity, inStock }) => [stockQuantity, inStock]), [
    [3, true],
    [0, false],
  ]);
  assert.equal(view[0].stockQuantity, 3);
});

test("super admins can view the global total or a selected shop quantity", () => {
  const actor = { profile: { role: "super_admin" } };
  const stockRows = [{ shopId: "annex", productId: "p1", quantity: 3 }];

  assert.equal(buildInventoryViewProducts(products, stockRows, { actor })[0].stockQuantity, 19);
  const selected = buildInventoryViewProducts(products, stockRows, {
    actor,
    selectedShopId: "annex",
  });
  assert.deepEqual(selected.map((product) => product.stockQuantity), [3, 0]);
  assert.equal(selected[0].stockQuantity, 3);
});

test("shop breakdown includes zero stock for shops with no stock document", () => {
  assert.deepEqual(buildShopStockBreakdown("p1", [
    { shopId: "annex", productId: "p1", quantity: 3 },
  ], [
    { id: "annex", name: "CBD Annex" },
    { id: "west", name: "Westlands" },
  ]), [
    { shopId: "annex", shopName: "CBD Annex", quantity: 3 },
    { shopId: "west", shopName: "Westlands", quantity: 0 },
  ]);
});
