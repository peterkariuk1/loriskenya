const MAX_BATCH_OPERATIONS = 500;
const WRITES_PER_PRODUCT = 3;
const MAX_RULE_ACCESS_CALLS_PER_BATCH = 20;
const SHARED_RULE_ACCESS_CALLS = 2;
const RULE_ACCESS_CALLS_PER_PRODUCT = 3;
const RULE_ACCESS_CALL_SAFETY_MARGIN = 1;
const PRODUCTS_PER_BATCH = Math.min(
  Math.floor(MAX_BATCH_OPERATIONS / WRITES_PER_PRODUCT),
  Math.floor(
    (MAX_RULE_ACCESS_CALLS_PER_BATCH - SHARED_RULE_ACCESS_CALLS - RULE_ACCESS_CALL_SAFETY_MARGIN)
      / RULE_ACCESS_CALLS_PER_PRODUCT,
  ),
);

const productName = (product) => (
  typeof product?.name === "string" && product.name.trim()
    ? product.name.trim()
    : "Unnamed product"
);

export function planShopStockInitialization({
  products = [],
  existingStockDocumentIds = [],
  existingProductIds = [],
  shop,
} = {}) {
  if (!shop || typeof shop.id !== "string" || !shop.id) {
    throw new TypeError("A shop with an id is required.");
  }
  if (!Array.isArray(products)) {
    throw new TypeError("Products must be an array.");
  }

  const existingIds = new Set(existingStockDocumentIds);
  const existingProducts = new Set(existingProductIds.map(String));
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

    if (existingIds.has(stockId) || existingProducts.has(product.id)) {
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
      estimatedRuleAccessCalls: SHARED_RULE_ACCESS_CALLS
        + batchProducts.length * RULE_ACCESS_CALLS_PER_PRODUCT,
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
