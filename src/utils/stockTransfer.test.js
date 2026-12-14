import assert from "node:assert/strict";
import test from "node:test";
import { getStockTransferValidationError } from "./stockTransfer.js";

const transfer = {
  sourceShopId: "cbd",
  destinationShopId: "westlands",
  sourceQuantity: 12,
  destinationQuantity: 3,
  quantity: 4,
};

test("accepts a positive whole-number transfer within available stock", () => {
  assert.equal(getStockTransferValidationError(transfer), "");
});

test("rejects identical or missing shops", () => {
  assert.match(getStockTransferValidationError({ ...transfer, destinationShopId: "cbd" }), /different shops/);
  assert.match(getStockTransferValidationError({ ...transfer, sourceShopId: "" }), /Choose an active/);
});

test("rejects absent, negative, fractional or unsafe stock quantities", () => {
  for (const sourceQuantity of [undefined, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.match(
      getStockTransferValidationError({ ...transfer, sourceQuantity }),
      /invalid stock quantity/,
    );
  }
});

test("rejects zero, negative, fractional and over-stock transfer quantities", () => {
  for (const quantity of [0, -1, 1.5, 13]) {
    assert.notEqual(getStockTransferValidationError({ ...transfer, quantity }), "");
  }
});

test("rejects unsafe destination totals and overlong notes", () => {
  assert.match(
    getStockTransferValidationError({
      ...transfer,
      destinationQuantity: Number.MAX_SAFE_INTEGER,
      quantity: 1,
    }),
    /exceeds the supported/,
  );
  assert.match(getStockTransferValidationError({ ...transfer, note: "x".repeat(501) }), /500 characters/);
});
