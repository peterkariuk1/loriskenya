import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOfferDoc,
  describeOffer,
  getEligibleProducts,
  getOfferStatus,
  previewOffer,
  priceCutUnitPrice,
  STATUS,
  validateOffer,
} from "./offerModel.js";

const now = new Date("2026-11-12T10:00:00Z");
const later = new Date("2026-11-20T10:00:00Z");
const earlier = new Date("2026-11-01T10:00:00Z");

const products = [
  { id: "a", name: "Amber", category: "Loris Perfumes", price: 2000, stockQuantity: 5 },
  { id: "b", name: "Breeze", category: "loris perfume", price: 1500, stockQuantity: 0 },
  { id: "c", name: "Cedar", category: "Cologne", price: 800, stockQuantity: 3 },
];

const base = {
  name: "November Sale",
  type: "price_cut",
  targetType: "products",
  productIds: ["a"],
  categories: [],
  params: { mode: "percent_off", value: "20" },
  startAt: earlier,
  endAt: later,
};

test("status is computed from dates and pause", () => {
  assert.equal(getOfferStatus(base, now), STATUS.ACTIVE);
  assert.equal(getOfferStatus({ ...base, paused: true }, now), STATUS.PAUSED);
  assert.equal(getOfferStatus({ ...base, startAt: later, endAt: new Date("2026-12-01") }, now), STATUS.SCHEDULED);
  assert.equal(getOfferStatus({ ...base, endAt: now, paused: true }, now), STATUS.EXPIRED);
  assert.equal(getOfferStatus({ ...base, endAt: { toDate: () => earlier } }, now), STATUS.EXPIRED);
});

test("category targets match regardless of case or plurality", () => {
  const offer = { ...base, targetType: "categories", categories: ["Loris Perfumes"] };
  assert.deepEqual(getEligibleProducts(offer, products).map((p) => p.id), ["a", "b"]);
  assert.deepEqual(getEligibleProducts(offer, products, { inStockOnly: true }).map((p) => p.id), ["a"]);
});

test("price cut math stays in whole shillings and never below zero", () => {
  assert.equal(priceCutUnitPrice({ price: 1999 }, { mode: "percent_off", value: 15 }), 1699);
  assert.equal(priceCutUnitPrice({ price: 1000 }, { mode: "amount_off", value: 1500 }), 0);
  assert.equal(priceCutUnitPrice({ price: 1000 }, { mode: "new_price", value: 1200 }), 1000);
});

test("validation", () => {
  const check = (offer) => validateOffer(offer, { products, now }).errors;
  assert.deepEqual(check(base), {});
  assert.ok(check({ ...base, name: "x".repeat(41) }).name);
  assert.ok(check({ ...base, productIds: [] }).targets);
  assert.ok(check({ ...base, endAt: earlier }).endAt);
  assert.ok(check({ ...base, productIds: ["a", "c"], params: { mode: "new_price", value: "500" } }).mode);
  assert.ok(check({ ...base, params: { mode: "new_price", value: "2000" } }).value);
  assert.ok(check({ ...base, productIds: ["a", "c"], params: { mode: "amount_off", value: "800" } }).value);
  assert.ok(check({ ...base, params: { mode: "percent_off", value: "100" } }).value);
  const bundle = { ...base, type: "bundle", productIds: ["a", "c"], params: { quantity: "2", bundlePrice: "4000" } };
  assert.ok(check(bundle).bundlePrice);
  const ok = validateOffer({ ...bundle, params: { quantity: "2", bundlePrice: "2500" } }, { products, now });
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.warnings.length, 1);
});

test("warns when another live offer covers the same product", () => {
  const other = { ...base, id: "x", name: "Other", targetType: "categories", categories: ["loris perfume"] };
  const { warnings } = validateOffer(base, { products, otherOffers: [other, { ...other, id: "y", paused: true }], now });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Other/);
});

test("preview and description", () => {
  assert.equal(previewOffer(base, products[0]).saving, 400);
  const bundle = { ...base, type: "bundle", params: { quantity: "2", bundlePrice: "3000" } };
  assert.equal(previewOffer(bundle, products[0]).saving, 1000);
  assert.equal(describeOffer(buildOfferDoc(bundle)), "2 for KES 3,000");
  const bogo = { ...base, type: "buy_get_free", params: { buyQty: "3", freeQty: "1", freeFrom: "same_product" } };
  assert.equal(describeOffer(buildOfferDoc(bogo)), "Buy 3, get 1 free");
  assert.equal(previewOffer(bogo, products[0]).saving, 2000);
});

test("offer preview does not claim stock availability when the admin cannot read stock", () => {
  const bogo = { ...base, type: "buy_get_free", params: { buyQty: "1", freeQty: "1", freeFrom: "any_in_offer" } };
  const preview = previewOffer(bogo, products[0], products, false);
  assert.match(preview.lines[0], /eligible item/);
  assert.match(preview.lines[1], /selected shop/);
});

test("banner shows one offer: switched on, active, ending soonest, ties newest", async () => {
  const { pickBannerOffer, normalizeBannerStyle } = await import("./offerModel.js");
  const offer = (id, endAt, extra = {}) => ({ ...base, id, endAt: new Date(endAt), showInBanner: true, ...extra });
  const offers = [
    offer("late", "2026-11-30"),
    offer("soon-old", "2026-11-15", { createdAt: new Date("2026-10-01") }),
    offer("soon-new", "2026-11-15", { createdAt: new Date("2026-11-01") }),
    offer("off", "2026-11-13", { showInBanner: false }),
    offer("paused", "2026-11-13", { paused: true }),
  ];
  assert.equal(pickBannerOffer(offers, now).id, "soon-new");
  assert.equal(pickBannerOffer([offers[3], offers[4]], now), null);
  // The most recently selected offer wins over one ending sooner.
  const selected = offer("selected", "2026-11-30", { bannerSelectedAt: new Date("2026-11-12T09:00:00Z") });
  assert.equal(pickBannerOffer([...offers, selected], now).id, "selected");
  assert.equal(pickBannerOffer([...offers, { ...selected, paused: true }], now).id, "soon-new");
  assert.deepEqual(normalizeBannerStyle({ background: "red", align: "right" }).background, "#1A1A1A");
  assert.equal(normalizeBannerStyle({ align: "right" }).align, "right");
});
