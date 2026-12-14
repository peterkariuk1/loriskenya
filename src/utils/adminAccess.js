export const ROLES = Object.freeze({
  SUPER_ADMIN: "super_admin",
  ADMIN: "admin",
  CUSTOMER: "customer",
});

export const isSuperAdmin = (user) => user?.role === ROLES.SUPER_ADMIN;

export const isShopAdmin = (user, shop) => (
  user?.role === ROLES.ADMIN
  && typeof user.shopId === "string"
  && user.shopId.length > 0
  && shop?.id === user.shopId
  && shop.active === true
);

export const productPermissions = (user, shop) => {
  if (isSuperAdmin(user)) return { editStock: true, editProduct: true };
  if (!isShopAdmin(user, shop)) return { editStock: false, editProduct: false };

  const permissions = shop.permissions?.products;
  return {
    editStock: permissions?.editStock === true,
    editProduct: permissions?.editProduct === true,
  };
};

export const canPrintProducts = (user, shop) => {
  if (isSuperAdmin(user)) return true;
  const permissions = productPermissions(user, shop);
  return permissions.editProduct || permissions.editStock;
};

export const canTransferStock = (user, shop) => (
  isSuperAdmin(user) || productPermissions(user, shop).editStock
);

export const canAccessPage = (user, shop, page) => {
  if (isSuperAdmin(user)) return true;
  if (!isShopAdmin(user, shop)) return false;
  if (page === "sales" || page === "all-sales") return true;
  if (page === "transfers") return canTransferStock(user, shop);
  if (page === "products") {
    const permissions = productPermissions(user, shop);
    return permissions.editStock || permissions.editProduct;
  }
  if (page === "shops") return false;

  return shop.permissions?.[page] === true;
};
