import assert from "node:assert/strict";
import test from "node:test";
import { buildPrintModel } from "./productPrintModel.js";
import { escapePrintHtml, getProductPrintFilename, renderProductPrintHtml } from "./productPrintRenderer.js";

const actor = {
  profile: { uid: "root", role: "super_admin", displayName: "Admin & Co" },
  printedAt: new Date("2026-12-14T07:24:00.000Z"),
};

test("renderer escapes hostile product, shop, and user strings", () => {
  const model = buildPrintModel({
    products: [{
      id: "p1",
      name: '<script>alert("x")</script> & "Perfume"',
      price: 1200,
      category: 'A & "B"',
      gender: "men",
    }],
    stockRows: [{ shopId: "shop-a", productId: "p1", quantity: 1 }],
    shops: [{ id: "shop-a", name: '<img src=x onerror="bad"> & Co' }],
    actor,
    options: { shopId: "shop-a", includeStock: true, includeShop: true, hideZeroStock: false },
  });
  const html = renderProductPrintHtml(model);

  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;Perfume&quot;"));
  assert.ok(html.includes("A &amp; &quot;B&quot;"));
  assert.ok(html.includes("&lt;img src=x onerror=&quot;bad&quot;&gt; &amp; Co"));
  assert.ok(html.includes("Admin &amp; Co"));
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img"), false);
});

test("renderer repeats table headings, prints Nairobi metadata, totals, and black-and-white CSS", () => {
  const model = buildPrintModel({
    products: [{ id: "p1", name: "Amber", price: 1200, category: "Cologne", gender: "unisex" }],
    stockRows: [{ shopId: "shop-a", productId: "p1", quantity: 1200 }],
    shops: [{ id: "shop-a", name: "CBD" }],
    actor,
    options: { shopId: "shop-a", includeStock: true, includeShop: true, hideZeroStock: false },
  });
  const html = renderProductPrintHtml(model);

  assert.match(html, /Shop:<\/strong> CBD/);
  assert.match(html, /Printed by:<\/strong> Admin &amp; Co/);
  assert.match(html, /14 Dec 2026/);
  assert.match(html, /Stock<\/th>/);
  assert.match(html, /Grand total · 1,200 units/);
  assert.match(html, /@page/);
  assert.match(html, /@bottom-right/);
  assert.match(html, /display: table-header-group/);
  assert.match(html, /break-inside: avoid/);
  assert.match(html, /A4 portrait/);
  assert.doesNotMatch(html, /<img|https?:\/\//);
});

test("renderer prints the missing-stock warning", () => {
  const model = buildPrintModel({
    products: [{ id: "p1", name: "Amber", price: 1200 }],
    stockRows: [],
    shops: [{ id: "shop-a", name: "CBD" }],
    actor: {
      profile: { uid: "staff", role: "admin", shopId: "shop-a" },
      shop: { id: "shop-a", name: "CBD", active: true, permissions: { products: { editStock: true } } },
    },
    options: { includeStock: true, includeShop: true },
  });
  const html = renderProductPrintHtml(model);

  assert.match(html, /No stock records exist for CBD yet\. Run the stock initialization \(Shops page\) or record stock first\./);
});

test("filename uses a normalized scope slug and the Nairobi date", () => {
  const model = buildPrintModel({
    products: [],
    shops: [{ id: "shop-a", name: "CBD Nairobi" }],
    actor,
    options: { shopId: "shop-a", includeStock: false, includeShop: false },
  });
  assert.equal(getProductPrintFilename(model), "Products-cbd-nairobi-2026-12-14");
});

test("HTML escape utility handles all HTML-sensitive characters", () => {
  assert.equal(escapePrintHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});
