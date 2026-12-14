const MAX_BATCH_OPERATIONS = 400;
const WRITES_PER_PRODUCT = 2;
const PRODUCTS_PER_BATCH = Math.floor(MAX_BATCH_OPERATIONS / WRITES_PER_PRODUCT);

const productName = (product) => (
  typeof product?.name === "string" && product.name.trim()
    ? product.name.trim()
    : "Unnamed product"
);

export function planShopStockInitialization({
  products = [],
  existingStockDocumentIds = [],
  shop,
} = {}) {
  if (!shop || typeof shop.id !== "string" || !shop.id) {
    throw new TypeError("A shop with an id is required.");
  }
  if (!Array.isArray(products)) {
    throw new TypeError("Products must be an array.");
  }

  const existingIds = new Set(existingStockDocumentIds);
  const creates = [];
  const skips = [];
  const invalidQuantities = [];

  products.forEach((product) => {
    if (!product || typeof product.id !== "string" || !product.id) {
      throw new TypeError("Every product must have an id.");
    }

    const stockId = `${shop.id}__${product.id}`;
    const entry = {
      productId: product.id,
      productName: productName(product),
      shopId: shop.id,
      shopName: shop.name || "",
      stockId,
    };

    if (existingIds.has(stockId)) {
      skips.push(entry);
      return;
    }

    const rawQuantity = product.stockQuantity;
    const validQuantity = typeof rawQuantity === "number"
      && Number.isFinite(rawQuantity)
      && Number.isInteger(rawQuantity)
      && rawQuantity >= 0;
    const quantity = validQuantity ? rawQuantity : 0;

    if (!validQuantity) {
      invalidQuantities.push({
        productId: product.id,
        productName: entry.productName,
        value: rawQuantity,
      });
    }

    creates.push({ ...entry, quantity });
  });

  const batches = [];
  for (let index = 0; index < creates.length; index += PRODUCTS_PER_BATCH) {
    const batchProducts = creates.slice(index, index + PRODUCTS_PER_BATCH);
    batches.push({
      products: batchProducts,
      writeCount: batchProducts.length * WRITES_PER_PRODUCT,
    });
  }

  return {
    shopId: shop.id,
    shopName: shop.name || "",
    totalProducts: products.length,
    creates,
    skips,
    invalidQuantities,
    totalUnits: creates.reduce((sum, product) => sum + product.quantity, 0),
    writeCount: creates.length * WRITES_PER_PRODUCT,
    batches,
  };
}
