import { getStockQuantity } from "./inventory.js";

const isSuperAdmin = (actor) => actor?.profile?.role === "super_admin";

export function buildInventoryViewProducts(
  products = [],
  stockRows = [],
  { actor, selectedShopId = "all" } = {}
) {
  const superAdmin = isSuperAdmin(actor);
  const shopId = superAdmin ? selectedShopId : actor?.shop?.id;

  if (superAdmin && shopId === "all") {
    return products.map((product) => {
      const quantity = getStockQuantity(product);
      return { ...product, stockQuantity: quantity, inStock: quantity > 0 };
    });
  }

  const stockByProductId = new Map(
    stockRows
      .filter((stock) => stock?.shopId === shopId && stock?.productId)
      .map((stock) => [String(stock.productId), stock.quantity])
  );

  return products.map((product) => {
    const safeProduct = { ...product };
    delete safeProduct.stockQuantity;
    delete safeProduct.inStock;
    const quantity = Number(stockByProductId.get(String(product.id)));
    const shopQuantity = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0;
    return { ...safeProduct, stockQuantity: shopQuantity, inStock: shopQuantity > 0 };
  });
}

export function buildShopStockBreakdown(productId, stockRows = [], shops = []) {
  const quantities = new Map(
    stockRows
      .filter((stock) => stock?.productId === productId)
      .map((stock) => [stock.shopId, Number(stock.quantity) || 0])
  );
  return shops.map((shop) => ({
    shopId: shop.id,
    shopName: shop.name || "Unnamed shop",
    quantity: quantities.get(shop.id) || 0,
  }));
}
