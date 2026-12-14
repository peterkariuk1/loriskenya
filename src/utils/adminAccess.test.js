import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccessPage,
  canPrintProducts,
  canTransferStock,
  isShopAdmin,
  isSuperAdmin,
  productPermissions,
  ROLES,
} from "./adminAccess.js";

const shop = {
  id: "shop-a",
  active: true,
  permissions: {
    dashboard: false,
    offers: false,
    customers: false,
    orders: false,
    products: { editStock: false, editProduct: false },
  },
};

test("super admins can access every page without a shop", () => {
  const user = { role: ROLES.SUPER_ADMIN };

  assert.equal(isSuperAdmin(user), true);
  assert.equal(isShopAdmin(user, null), false);
  for (const page of [
    "dashboard", "offers", "customers", "orders", "sales", "all-sales",
    "products", "shops", "transfers", "stock-initialization", "unknown",
  ]) {
    assert.equal(canAccessPage(user, null, page), true);
  }
  assert.deepEqual(productPermissions(user, null), { editStock: true, editProduct: true });
  assert.equal(canPrintProducts(user, null), true);
  assert.equal(canTransferStock(user, null), true);
});

test("shop admins receive only explicit permissions and the two always-on pages", () => {
  const user = { role: ROLES.ADMIN, shopId: shop.id };

  assert.equal(isShopAdmin(user, shop), true);
  assert.equal(canAccessPage(user, shop, "sales"), true);
  assert.equal(canAccessPage(user, shop, "all-sales"), true);
  assert.equal(canAccessPage(user, shop, "dashboard"), false);
  assert.equal(canAccessPage(user, shop, "offers"), false);
  assert.equal(canAccessPage(user, shop, "products"), false);
  assert.equal(canAccessPage(user, shop, "transfers"), false);
  assert.equal(canPrintProducts(user, shop), false);
  assert.equal(canTransferStock(user, shop), false);

  const stockEditor = {
    ...shop,
    permissions: { ...shop.permissions, products: { editStock: true, editProduct: false } },
  };
  assert.equal(canAccessPage(user, stockEditor, "products"), true);
  assert.equal(canAccessPage(user, stockEditor, "transfers"), true);
  assert.deepEqual(productPermissions(user, stockEditor), { editStock: true, editProduct: false });
  assert.equal(canPrintProducts(user, stockEditor), true);
  assert.equal(canTransferStock(user, stockEditor), true);

  const productEditor = {
    ...shop,
    permissions: { ...shop.permissions, products: { editStock: false, editProduct: true } },
  };
  assert.equal(canAccessPage(user, productEditor, "products"), true);
  assert.equal(canAccessPage(user, productEditor, "transfers"), false);
  assert.equal(canPrintProducts(user, productEditor), true);
  assert.equal(canTransferStock(user, productEditor), false);
});

test("missing, mismatched, inactive, or malformed shops deny shop-admin access", () => {
  const user = { role: ROLES.ADMIN, shopId: shop.id };

  assert.equal(isShopAdmin(user, null), false);
  assert.equal(isShopAdmin(user, { ...shop, id: "shop-b" }), false);
  assert.equal(isShopAdmin(user, { ...shop, active: false }), false);
  assert.equal(isShopAdmin({ ...user, shopId: "" }, shop), false);
  assert.equal(canAccessPage({ role: "unknown", shopId: shop.id }, shop, "sales"), false);
  assert.equal(canAccessPage(user, { ...shop, permissions: null }, "dashboard"), false);
  assert.deepEqual(productPermissions(user, { ...shop, permissions: null }), { editStock: false, editProduct: false });
});
