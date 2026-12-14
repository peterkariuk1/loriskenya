import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccessPage,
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
  for (const page of ["dashboard", "offers", "customers", "orders", "sales", "all-sales", "products", "shops"]) {
    assert.equal(canAccessPage(user, null, page), true);
  }
  assert.deepEqual(productPermissions(user, null), { editStock: true, editProduct: true });
});

test("shop admins receive only explicit permissions and the two always-on pages", () => {
  const user = { role: ROLES.ADMIN, shopId: shop.id };

  assert.equal(isShopAdmin(user, shop), true);
  assert.equal(canAccessPage(user, shop, "sales"), true);
  assert.equal(canAccessPage(user, shop, "all-sales"), true);
  assert.equal(canAccessPage(user, shop, "dashboard"), false);
  assert.equal(canAccessPage(user, shop, "offers"), false);
  assert.equal(canAccessPage(user, shop, "products"), false);

  const stockEditor = {
    ...shop,
    permissions: { ...shop.permissions, products: { editStock: true, editProduct: false } },
  };
  assert.equal(canAccessPage(user, stockEditor, "products"), true);
  assert.deepEqual(productPermissions(user, stockEditor), { editStock: true, editProduct: false });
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
