import assert from "node:assert/strict";
import test from "node:test";
import {
  clampPriceRange,
  filterProducts,
  getCategoryOptions,
  getGenderOptions,
  getPriceBounds,
  getStorefrontCategory,
  productMatchesCategory,
} from "./storefrontCategories.js";

const products = [
  { id: "a", category: "Diffusers", gender: "unisex", price: 1500 },
  { id: "b", category: "Room Spray", gender: "unisex", price: 900 },
  { id: "c", category: "Auto Perfumes", gender: "unisex", price: 600 },
  { id: "d", category: "Cologne", gender: "men", price: 2500 },
  { id: "e", category: "Niche Perfumes", gender: "women", price: 4000 },
  { id: "f", category: "Candles", gender: "unisex", price: 1200 },
];

test("maps routes to the right products regardless of case or plurality", () => {
  const ids = (slug) => products.filter((p) => productMatchesCategory(p, getStorefrontCategory(slug))).map((p) => p.id);
  assert.deepEqual(ids("house-fragrances"), ["a", "b", "c", "f"]);
  assert.deepEqual(ids("colognes"), ["d"]);
  assert.deepEqual(ids("men-perfumes"), ["d"]);
  assert.deepEqual(ids("women-perfumes"), ["e"]);
  assert.equal(productMatchesCategory({ gender: "female" }, getStorefrontCategory("women-perfumes")), true);
});

test("price bounds come from the page's products", () => {
  assert.deepEqual(getPriceBounds(products), { min: 600, max: 4000 });
  assert.deepEqual(getPriceBounds([]), { min: 0, max: 0 });
  assert.deepEqual(clampPriceRange({ min: 100, max: 99999 }, { min: 600, max: 4000 }), { min: 600, max: 4000 });
  assert.deepEqual(clampPriceRange(null, { min: 600, max: 4000 }), { min: 600, max: 4000 });
});

test("category counts follow the price filter", () => {
  const options = getCategoryOptions(products, { min: 1000, max: 2000 });
  const count = (key) => options.find((option) => option.key === key).count;
  assert.equal(count("diffuser"), 1);
  assert.equal(count("room spray"), 0);
  assert.equal(count("candle"), 1);
});

test("filters by price and any selected category", () => {
  const result = filterProducts(products, { range: { min: 0, max: 2000 }, categories: ["diffuser", "room spray"] });
  assert.deepEqual(result.map((p) => p.id), ["a", "b"]);
  assert.equal(filterProducts(products, { range: { min: 0, max: 5000 } }).length, products.length);
});

test("all-products page includes everything and filters by gender", () => {
  const config = getStorefrontCategory("all-products");
  assert.equal(products.every((p) => productMatchesCategory(p, config)), true);
  const range = { min: 0, max: 5000 };
  assert.deepEqual(getGenderOptions(products, range).map((o) => o.count), [1, 1, 4]);
  assert.deepEqual(getGenderOptions(products, range, ["cologne"]).map((o) => o.count), [1, 0, 0]);
  assert.deepEqual(filterProducts(products, { range, genders: ["women"] }).map((p) => p.id), ["e"]);
  assert.equal(getCategoryOptions(products, range, ["men"]).find((o) => o.key === "diffuser").count, 0);
});
