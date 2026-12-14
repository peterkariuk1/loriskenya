import assert from "node:assert/strict";
import test from "node:test";
import { buildPrintModel } from "./productPrintModel.js";

const shops = [
  { id: "shop-a", name: "CBD" },
  { id: "shop-b", name: "Mombasa" },
];

const products = [
  { id: "p1", name: "Zara", price: 2500, category: "Niche Perfumes", gender: "women", quantities: ["50ml"] },
  { id: "p2", name: "Amber", price: 1500, category: "Auto Perfumes", gender: "men", quantities: ["30ml"] },
  { id: "p3", name: "Cedar", price: 900, category: "Loris Perfumes", gender: "unisex", quantities: ["100ml"] },
  { id: "p4", name: "Dune", price: 1800, category: "Mystery Category", gender: "other" },
  { id: "p5", name: "Eden", price: 1200, gender: "" },
];

const stockRows = [
  { id: "shop-a__p1", shopId: "shop-a", productId: "p1", quantity: 3 },
  { id: "shop-a__p2", shopId: "shop-a", productId: "p2", quantity: 0 },
  { id: "shop-a__p3", shopId: "shop-a", productId: "p3", quantity: 2 },
  { id: "shop-b__p1", shopId: "shop-b", productId: "p1", quantity: 5 },
  { id: "shop-b__p2", shopId: "shop-b", productId: "p2", quantity: 0 },
];

const shopActor = (productPermissions) => ({
  profile: { uid: "staff", role: "admin", shopId: "shop-a", displayName: "Staff Member" },
  shop: { id: "shop-a", name: "CBD", active: true, permissions: { products: productPermissions } },
});

const superAdmin = {
  profile: { uid: "root", role: "super_admin", displayName: "Main Admin" },
};

test("product-only admins cannot expose stock or shop fields even with forged options", () => {
  const model = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: shopActor({ editProduct: true, editStock: false }),
    options: { includeStock: true, includeShop: true },
  });

  assert.deepEqual(model.columns.map((column) => column.key), ["productName", "price"]);
  assert.ok(model.rows.every((row) => !("stockQuantity" in row) && !("shopName" in row)));
  assert.equal(model.scopeLabel, "Catalogue");
});

test("stock-only and dual-permission shop admins are pinned to their assigned shop", () => {
  for (const permissions of [
    { editProduct: false, editStock: true },
    { editProduct: true, editStock: true },
  ]) {
    const model = buildPrintModel({
      products,
      stockRows,
      shops,
      actor: shopActor(permissions),
      options: { shopId: "shop-b", includeStock: true, includeShop: true, hideZeroStock: false },
    });

    assert.equal(model.scopeLabel, "CBD");
    assert.ok(model.rows.every((row) => row.shopName === "CBD"));
    assert.deepEqual(
      model.rows.map((row) => [row.productId, row.stockQuantity]),
      [["p2", 0], ["p3", 2], ["p4", 0], ["p5", 0], ["p1", 3]]
    );
  }
});

test("shop admins with stock permission always include their fixed shop column", () => {
  const model = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: shopActor({ editProduct: false, editStock: true }),
    options: { includeStock: true, includeShop: false, hideZeroStock: false },
  });
  assert.equal(model.options.includeShop, true);
  assert.ok(model.rows.every((row) => row.shopName === "CBD"));
});

test("super-admin All shops prints existing stock rows only and can include stored zero rows", () => {
  const hidden = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: superAdmin,
    options: { shopId: "all", includeStock: true, includeShop: true, hideZeroStock: true },
  });
  assert.deepEqual(
    hidden.rows.map((row) => [row.productId, row.shopName, row.stockQuantity]),
    [["p2", "Mombasa", 0], ["p3", "CBD", 2], ["p1", "CBD", 3], ["p1", "Mombasa", 5]]
      .filter((row) => row[2] > 0)
  );
  assert.equal(hidden.rows.some((row) => row.productId === "p4" || row.productId === "p5"), false);

  const includeZeros = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: superAdmin,
    options: { shopId: "all", includeStock: true, includeShop: true, hideZeroStock: false },
  });
  assert.equal(includeZeros.rowCount, stockRows.length);
  assert.equal(includeZeros.rows.some((row) => row.productId === "p4" || row.productId === "p5"), false);
  assert.equal(includeZeros.columns.find((column) => column.key === "shopName").label, "Shop");
});

test("super-admin can scope stock output to one selected shop", () => {
  const model = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: superAdmin,
    options: { shopId: "shop-b", includeStock: true, includeShop: false, hideZeroStock: false },
  });
  assert.equal(model.scopeLabel, "Mombasa");
  assert.deepEqual(model.rows.map((row) => [row.productId, row.stockQuantity]), [
    ["p2", 0], ["p3", 0], ["p4", 0], ["p5", 0], ["p1", 5],
  ]);
  assert.ok(model.rows.every((row) => !("shopName" in row)));
});

test("ungrouped rows are name-sorted and never include size labels", () => {
  const model = buildPrintModel({ products, actor: shopActor({ editProduct: true, editStock: false }) });
  assert.deepEqual(model.rows.map((row) => row.productName), ["Amber", "Cedar", "Dune", "Eden", "Zara"]);
  assert.equal(JSON.stringify(model).includes("50ml"), false);
});

test("gender groups use fixed order and unknown genders fall under Other", () => {
  const model = buildPrintModel({
    products,
    actor: shopActor({ editProduct: true, editStock: false }),
    options: { groupByGender: true },
  });
  assert.deepEqual(model.sections.map((section) => section.title), [
    "Men's products", "Women's products", "Unisex products", "Other",
  ]);
  assert.deepEqual(model.sections.map((section) => section.pageBreakBefore), [false, false, false, false]);
  assert.equal(buildPrintModel({
    products,
    actor: shopActor({ editProduct: true, editStock: false }),
    options: { groupByGender: true, startGroupsOnNewPage: true },
  }).sections[1].pageBreakBefore, true);
});

test("category groups follow configured order, then unknown names and Uncategorized", () => {
  const model = buildPrintModel({
    products,
    actor: shopActor({ editProduct: true, editStock: false }),
    options: { groupByCategory: true },
  });
  assert.deepEqual(model.sections.map((section) => section.title), [
    "Auto Perfumes", "Loris Perfumes", "Niche Perfumes", "Mystery Category", "Uncategorized",
  ]);
  assert.equal(model.sections[1].pageBreakBefore, false);
  assert.equal(buildPrintModel({
    products,
    actor: shopActor({ editProduct: true, editStock: false }),
    options: { groupByCategory: true, startGroupsOnNewPage: true },
  }).sections[1].pageBreakBefore, true);
});

test("gender and category grouping nests categories inside gender and calculates subtotals", () => {
  const model = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: shopActor({ editProduct: true, editStock: true }),
    options: {
      groupByGender: true,
      groupByCategory: true,
      includeStock: true,
      includeShop: false,
      hideZeroStock: false,
    },
  });
  const men = model.sections[0];
  assert.equal(men.title, "Men's products");
  assert.equal(men.children[0].title, "Auto Perfumes");
  assert.equal(men.productCount, 1);
  assert.equal(model.debug.afterGrouping, model.rowCount);
  assert.equal(men.totalUnits, 0);
  assert.equal(model.totalUnits, 5);
  assert.equal(model.sections.find((section) => section.title === "Women's products").totalUnits, 3);
});

test("a missing single-shop stock document is zero and hide-zero removes it", () => {
  const allRows = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: shopActor({ editProduct: false, editStock: true }),
    options: { includeStock: true, hideZeroStock: false },
  });
  assert.equal(allRows.rows.find((row) => row.productId === "p4").stockQuantity, 0);
  const filtered = buildPrintModel({
    products,
    stockRows,
    shops,
    actor: shopActor({ editProduct: false, editStock: true }),
    options: { includeStock: true, hideZeroStock: true },
  });
  assert.deepEqual(filtered.rows.map((row) => row.productId), ["p3", "p1"]);
});

test("empty, unauthorized and 1,000-product catalogues produce predictable models", () => {
  const empty = buildPrintModel({
    products: [],
    actor: shopActor({ editProduct: true, editStock: false }),
  });
  assert.equal(empty.rowCount, 0);
  assert.equal(empty.emptyMessage, "No products are available to print.");

  const denied = buildPrintModel({ products, actor: { profile: { role: "customer" } } });
  assert.equal(denied.rowCount, 0);
  assert.deepEqual(denied.columns.map((column) => column.key), ["productName", "price"]);

  const manyProducts = Array.from({ length: 1000 }, (_, index) => ({
    id: `p-${index}`,
    name: `Perfume ${index}`,
    price: index * 100,
    category: "Loris Perfumes",
    gender: "unisex",
  }));
  const many = buildPrintModel({
    products: manyProducts,
    actor: shopActor({ editProduct: true, editStock: false }),
  });
  assert.equal(many.rowCount, 1000);
  assert.equal(many.rows[0].productName, "Perfume 0");
  assert.equal(many.rows[999].productName, "Perfume 999");
});

test("catalogue printing ignores stock rows and keeps every permitted product", () => {
  const unreadableStockRows = new Proxy([], {
    get(target, property, receiver) {
      if (property === Symbol.iterator || property === "forEach") {
        throw new Error("Catalogue printing must not inspect stock rows");
      }
      return Reflect.get(target, property, receiver);
    },
  });
  const model = buildPrintModel({
    products,
    stockRows: unreadableStockRows,
    actor: shopActor({ editProduct: true, editStock: false }),
    options: { includeStock: true, includeShop: true },
  });

  assert.equal(model.rowCount, products.length);
  assert.equal(model.debug.afterPermissionFiltering, products.length);
  assert.equal(model.debug.afterStockRowJoin, products.length);
  assert.equal(model.debug.afterZeroStockFilter, products.length);
  assert.equal(model.debug.afterGrouping, products.length);
  assert.deepEqual(model.columns.map((column) => column.key), ["productName", "price"]);
});

test("empty stock results default to visible zero rows and explain missing records", () => {
  const actor = shopActor({ editProduct: false, editStock: true });
  const defaults = buildPrintModel({
    products,
    stockRows: [],
    shops,
    actor,
    options: { includeStock: true, includeShop: true },
  });
  assert.equal(defaults.options.hideZeroStock, false);
  assert.equal(defaults.rowCount, products.length);
  assert.ok(defaults.rows.every((row) => row.stockQuantity === 0));
  assert.equal(
    defaults.stockNotice,
    "No stock records exist for CBD yet. Run the stock initialization (Shops page) or record stock first."
  );

  const hidden = buildPrintModel({
    products,
    stockRows: [],
    shops,
    actor,
    options: { includeStock: true, includeShop: true, hideZeroStock: true },
  });
  assert.equal(hidden.rowCount, 0);
  assert.match(hidden.emptyMessage, /No stock records exist for CBD yet\./);
  assert.match(hidden.emptyMessage, /5 products found; all hidden by: Hide zero stock\./);
  assert.match(hidden.emptyMessage, /Deselect stock columns to print the catalogue instead\./);
});

test("print diagnostics count products through permission, join, filtering and grouping", () => {
  const manyProducts = Array.from({ length: 277 }, (_, index) => ({
    id: `p-${index}`,
    name: `Perfume ${index}`,
  }));
  const actor = shopActor({ editProduct: true, editStock: true });
  const cases = [
    {
      options: { includeStock: false, includeShop: false },
      counts: [277, 277, 277, 277, 277],
    },
    {
      options: { includeStock: true, includeShop: true, hideZeroStock: true },
      counts: [277, 277, 277, 0, 0],
    },
    {
      options: { includeStock: true, includeShop: true, hideZeroStock: false },
      counts: [277, 277, 277, 277, 277],
    },
  ];

  cases.forEach(({ options, counts }) => {
    const model = buildPrintModel({
      products: manyProducts,
      stockRows: [],
      shops,
      actor,
      options,
    });
    assert.deepEqual([
      model.debug.productsLoaded,
      model.debug.afterPermissionFiltering,
      model.debug.afterStockRowJoin,
      model.debug.afterZeroStockFilter,
      model.debug.afterGrouping,
    ], counts);
  });
});
