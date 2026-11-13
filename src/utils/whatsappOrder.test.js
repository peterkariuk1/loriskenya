import assert from "node:assert/strict";
import test from "node:test";
import { buildWhatsAppOrderMessage, getWhatsAppOrderUrl } from "./whatsappOrder.js";

test("keeps the checkout message format unchanged", () => {
  const message = buildWhatsAppOrderMessage("LOR-123456", [
    { name: "Oud Touch", quantity: 2, price: 1500 },
    { name: "Room Spray", quantity: 1, selling_price: 900 },
  ], 3900);
  assert.equal(message, [
    "Hello Loris Kenya, I would like to place an order (LOR-123456):",
    "",
    "*Order Details*",
    "------------------",
    "",
    "1) Oud Touch x2 - KSh 3000",
    "2) Room Spray x1 - KSh 900",
    "",
    "*Order Summary*",
    "Total: KSh 3900",
    "",
    "",
  ].join("\n"));
});

test("adds size and product link for a single product", () => {
  const message = buildWhatsAppOrderMessage("LOR-1", [{ name: "Velvet Rose", size: "50ml", quantity: 3, price: 2000 }], 6000, "https://www.loriskenya.com/product/?pid=abc");
  assert.match(message, /1\) Velvet Rose \(50ml\) x3 - KSh 6000\n/);
  assert.match(message, /Total: KSh 6000\n\nProduct link: https:\/\/www\.loriskenya\.com\/product\/\?pid=abc\n$/);
});

test("builds a wa.me link to the business number", () => {
  assert.equal(getWhatsAppOrderUrl("Hi there"), "https://wa.me/254753380900?text=Hi%20there");
});

test("shows offer prices, savings and free items", () => {
  const message = buildWhatsAppOrderMessage("LOR-2", [
    { name: "Amber", quantity: 2, regularPrice: 2000, lineTotal: 3200, regularTotal: 4000, offerName: "November Sale" },
    { name: "Cedar", quantity: 1, regularPrice: 999, lineTotal: 0, regularTotal: 999, offerName: "Buy 2, get 1", isFree: true },
  ], 3200);
  assert.match(message, /1\) Amber x2 - KSh 3200 \(was KSh 4000, November Sale\)\n/);
  assert.match(message, /2\) Cedar x1 - FREE \(Buy 2, get 1\)\n/);
  assert.match(message, /Subtotal: KSh 4999\nOffer savings: -KSh 1799\nTotal: KSh 3200\n/);
});
