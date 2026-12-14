import test from "node:test";
import assert from "node:assert/strict";
import { getShopDisplayName } from "./shopLabels.js";

test("labels missing shops without changing names for existing shops", () => {
  const existing = new Set(["cbd"]);

  assert.equal(getShopDisplayName("cbd", "CBD", existing), "CBD");
  assert.equal(getShopDisplayName("west", "Westlands", existing), "(deleted shop) Westlands");
  assert.equal(getShopDisplayName("west", "", existing), "(deleted shop) Unknown shop");
  assert.equal(getShopDisplayName("", "", existing), "Unknown shop");
});
