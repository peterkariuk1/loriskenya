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
