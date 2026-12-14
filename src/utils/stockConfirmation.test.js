import test from "node:test";
import assert from "node:assert/strict";
import { buildStockChangeSummary } from "./stockConfirmation.js";

const product = { id: "p1", name: "Rose", image: "/rose.jpg" };

test("builds add, remove, and set summaries with correct before and after quantities", () => {
  const add = buildStockChangeSummary({
    type: "add", product, shop: { name: "CBD" }, quantity: 20, before: 10,
  });
  const remove = buildStockChangeSummary({
    type: "remove", product, shop: { name: "CBD" }, quantity: 5, before: 10,
  });
  const set = buildStockChangeSummary({
    type: "set", product, shop: { name: "CBD" }, quantity: 4, before: 10,
  });

  assert.deepEqual(add.changes.map(({ before: from, after }) => [from, after]), [[10, 30]]);
  assert.deepEqual(remove.changes.map(({ before: from, after }) => [from, after]), [[10, 5]]);
  assert.deepEqual(set.changes.map(({ before: from, after }) => [from, after]), [[10, 4]]);
  assert.equal(add.isReduction, false);
  assert.equal(remove.isReduction, true);
  assert.equal(set.isReduction, true);
});

test("builds transfer summaries for both shops and flags large or zeroing changes", () => {
  const transfer = buildStockChangeSummary({
    type: "transfer",
    product,
    sourceShop: { name: "CBD" },
    destinationShop: { name: "Westlands" },
    quantity: 5,
    before: 10,
    after: 2,
  });

  assert.deepEqual(transfer.changes.map(({ shopName, before, after }) => [shopName, before, after]), [
    ["CBD", 10, 5],
    ["Westlands", 2, 7],
  ]);
  assert.equal(transfer.isReduction, true);
  assert.equal(transfer.requiresAcknowledgement, false);
});

test("requires explicit acknowledgement for changes over 100 units or a shop emptied", () => {
  const large = buildStockChangeSummary({
    type: "remove", product, shop: { name: "CBD" }, quantity: 101, before: 200,
  });
  const emptied = buildStockChangeSummary({
    type: "remove", product, shop: { name: "CBD" }, quantity: 10, before: 10,
  });

  assert.equal(large.requiresAcknowledgement, true);
  assert.equal(emptied.requiresAcknowledgement, true);
});
