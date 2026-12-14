import assert from "node:assert/strict";
import test from "node:test";
import { buildSaleItems, getPosStockIssue, getPosTotals, posFreeKey, priceSale, unitsByProduct } from "./posSale.js";

const live = { startAt: new Date("2026-01-01"), endAt: new Date("2099-01-01"), createdAt: new Date("2026-01-01") };
const amber = { id: "a", name: "Amber", category: "Perfume", price: 2000, stockQuantity: 10 };
const breeze = { id: "b", name: "Breeze", category: "Perfume", price: 1500, stockQuantity: 10 };
const cedar = { id: "c", name: "Cedar", category: "Cologne", price: 1000, stockQuantity: 10 };
const dune = { id: "d", name: "Dune", category: "Gift", price: 800, stockQuantity: 10 };
const byId = new Map([amber, breeze, cedar, dune].map((product) => [product.id, product]));

const cut = { ...live, id: "cut", name: "Amber Sale", type: "price_cut", targetType: "products", productIds: ["a"], params: { mode: "amount_off", value: 500 } };
const bundle = { ...live, id: "bun", name: "Cologne Duo", type: "bundle", targetType: "products", productIds: ["c"], params: { quantity: 2, bundlePrice: 1500 } };
const freeSame = { ...live, id: "bogo", name: "Breeze 2+1", type: "buy_get_free", targetType: "products", productIds: ["b"], params: { buyQty: 2, freeQty: 1, freeFrom: "same_product" } };
const freePick = { ...live, id: "pick", name: "Gift with Dune", type: "buy_get_free", targetType: "categories", categories: ["Gift"], params: { buyQty: 1, freeQty: 1, freeFrom: "any_in_offer" } };
const offers = [cut, bundle, freeSame, freePick];

test("a sale with a price cut, a bundle and free items", () => {
  const cart = [
    { key: "a", id: "a", quantity: 1 },
    { key: "c", id: "c", quantity: 2 },
    { key: "b", id: "b", quantity: 2 },
    { key: "d", id: "d", quantity: 1 },
    { key: posFreeKey("d", "pick"), id: "d", quantity: 1, freeFor: "pick" },
  ];
  const pricing = priceSale(cart, byId, offers);
  // 1500 (cut) + 1500 (bundle) + 3000 (2 Breeze) + 0 (free Breeze) + 800 (Dune) + 0 (free Dune)
  assert.equal(pricing.total, 6800);
  assert.equal(pricing.totalSaved, 500 + 500 + 1500 + 800);

  // Stock comes off every unit handed over, including free ones.
  const units = Object.fromEntries([...unitsByProduct(pricing)].map(([id, entry]) => [id, entry.quantity]));
  assert.deepEqual(units, { a: 1, c: 2, b: 3, d: 2 });

  const items = buildSaleItems(pricing);
  const freeBreeze = items.find((item) => item.id === "b" && item.isFree);
  assert.deepEqual(
    { quantity: freeBreeze.quantity, appliedPrice: freeBreeze.appliedPrice, offerName: freeBreeze.offerName, regularPrice: freeBreeze.regularPrice },
    { quantity: 1, appliedPrice: 0, offerName: "Breeze 2+1", regularPrice: 1500 }
  );
  assert.equal(items.reduce((sum, item) => sum + item.lineTotal, 0), pricing.total);
  assert.ok(items.every((item) => "offerId" in item && "offerType" in item && "isFree" in item));

  // Cash discount comes off the offer-adjusted total and can't exceed it.
  assert.deepEqual(
    (({ subtotal, discount, total }) => ({ subtotal, discount, total }))(getPosTotals(pricing, "300")),
    { subtotal: 6800, discount: 300, total: 6500 }
  );
  assert.notEqual(getPosTotals(pricing, "6801").discountError, "");
});

test("an expired offer is not applied when the sale is re-priced", () => {
  const cart = [{ key: "a", id: "a", quantity: 1 }];
  const later = new Date("2099-02-01");
  assert.equal(priceSale(cart, byId, offers, later).total, 2000);
});

test("POS availability is based only on the selected shop stock records", () => {
  const units = new Map([["a", { productId: "a", name: "Amber", quantity: 2 }]]);
  const stockRows = [
    { shopId: "cbd", productId: "a", quantity: 8 },
    { shopId: "annex", productId: "a", quantity: 1 },
  ];

  assert.deepEqual(getPosStockIssue(units, stockRows, "annex"), {
    productId: "a",
    name: "Amber",
    quantity: 2,
    available: 1,
  });
  assert.equal(getPosStockIssue(units, stockRows, "cbd"), null);
  assert.deepEqual(getPosStockIssue(units, stockRows, "missing"), {
    productId: "a",
    name: "Amber",
    quantity: 2,
    available: 0,
  });
});
