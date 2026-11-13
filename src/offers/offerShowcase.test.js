import assert from "node:assert/strict";
import test from "node:test";
import { getBundleShowcase, getGiftShowcase } from "./offerShowcase.js";

const live = { startAt: new Date("2026-01-01"), endAt: new Date("2099-01-01") };
const products = [
  { id: "a", name: "Amber", category: "Loris Perfumes", price: 2000, stockQuantity: 4 },
  { id: "b", name: "Breeze", category: "Loris Perfumes", price: 1500, stockQuantity: 2 },
  { id: "c", name: "Cedar", category: "Loris Perfumes", price: 1000, stockQuantity: 0 },
  { id: "d", name: "Dune", category: "Loris Perfumes", price: 1200, stockQuantity: 3 },
];

test("bundle naming exactly N products shows those products", () => {
  const offer = { ...live, id: "o", type: "bundle", targetType: "products", productIds: ["a", "b", "d"], params: { quantity: 3, bundlePrice: 4000 } };
  const show = getBundleShowcase(offer, products);
  assert.equal(show.isMixMatch, false);
  assert.deepEqual(show.featured.map((p) => p.id), ["a", "b", "d"]);
  assert.equal(show.regularTotal, 4700);
  assert.equal(show.saving, 700);
});

test("category bundle is mix & match and skips out-of-stock products", () => {
  const offer = { ...live, id: "o", type: "bundle", targetType: "categories", categories: ["Loris Perfumes"], params: { quantity: 2, bundlePrice: 3000 } };
  const show = getBundleShowcase(offer, products);
  assert.equal(show.isMixMatch, true);
  assert.ok(show.featured.every((p) => p.id !== "c"));
});

test("gift showcase for both free-item modes", () => {
  const same = { ...live, id: "s", type: "buy_get_free", targetType: "products", productIds: ["a"], params: { buyQty: 2, freeQty: 1, freeFrom: "same_product" } };
  assert.equal(getGiftShowcase(same, products).saving, 2000);
  const pick = { ...live, id: "p", type: "buy_get_free", targetType: "categories", categories: ["Loris Perfumes"], params: { buyQty: 1, freeQty: 1, freeFrom: "any_in_offer" } };
  const show = getGiftShowcase(pick, products);
  assert.equal(show.pickFree, true);
  assert.equal(show.saving, 2000);
  assert.ok(show.eligible.every((p) => p.stockQuantity > 0));
});

test("special offers grid shows every active offer of every type together", async () => {
  const { getSpecialOfferEntries } = await import("./offerShowcase.js");
  const now = new Date("2026-11-12T10:00:00Z");
  const at = (day) => new Date(`2026-11-${day}T10:00:00Z`);
  const offer = (id, type, params, extra = {}) => ({
    ...live, id, name: id, type, targetType: "products", productIds: ["a", "b"], params, createdAt: at(10), ...extra,
  });
  const cut = { mode: "percent_off", value: 10 };
  const offers = [
    offer("november-sale", "price_cut", cut, { productIds: ["a"], createdAt: at("05") }),
    offer("perfume-duo", "bundle", { quantity: 2, bundlePrice: 3000 }, { createdAt: at("06") }),
    offer("buy-2-get-1", "buy_get_free", { buyQty: 2, freeQty: 1, freeFrom: "same_product" }, { createdAt: at("07") }),
    offer("summer-discount", "price_cut", cut, { productIds: ["b", "d"], createdAt: at("08") }),
    offer("expired-sale", "price_cut", cut, { productIds: ["d"], endAt: at("11") }),
    offer("paused-bundle", "bundle", { quantity: 2, bundlePrice: 3000 }, { paused: true }),
    offer("all-out-of-stock", "price_cut", cut, { productIds: ["c"] }),
  ];
  const entries = getSpecialOfferEntries(offers, products, now);
  const offerIds = [...new Set(entries.map((entry) => entry.offer.id))];
  assert.deepEqual(offerIds, ["summer-discount", "buy-2-get-1", "perfume-duo", "november-sale"]);
  assert.deepEqual(entries.filter((e) => e.kind === "product").map((e) => e.product.id), ["b", "d", "a"]);
  // The banner switch never affects the grid.
  const withBanner = offers.map((item) => ({ ...item, showInBanner: item.id === "perfume-duo" }));
  assert.deepEqual(getSpecialOfferEntries(withBanner, products, now).map((e) => e.key), entries.map((e) => e.key));
});
