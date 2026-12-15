import { isProductAvailable } from "./inventory.js";

const validQuantity = (value) => Number.isSafeInteger(value) && value >= 0;

export function planShopStockDelta({ productId, shopId, productTotal, shopQuantity, delta, operationId, lastOperationId }) {
  if (!productId || !shopId) throw new TypeError("Product and shop are required.");
  if (!validQuantity(productTotal) || !validQuantity(shopQuantity)) {
    throw new Error("Stock quantities must be non-negative whole numbers.");
  }
  if (!Number.isSafeInteger(delta)) throw new Error("Stock changes must be whole numbers.");
  if (operationId && operationId === lastOperationId) {
    return {
      productId, shopId, previousShopQuantity: shopQuantity, nextShopQuantity: shopQuantity,
      previousProductTotal: productTotal, nextProductTotal: productTotal,
      inStock: productTotal > 0, alreadyApplied: true,
    };
  }
  const nextShopQuantity = shopQuantity + delta;
  const nextProductTotal = productTotal + delta;
  if (!validQuantity(nextShopQuantity) || !validQuantity(nextProductTotal)) {
    throw new Error("The stock change would make a quantity invalid or negative.");
  }
  return {
    productId,
    shopId,
    previousShopQuantity: shopQuantity,
    nextShopQuantity,
    previousProductTotal: productTotal,
    nextProductTotal,
    inStock: nextProductTotal > 0,
    alreadyApplied: false,
  };
}

export function planShopStockSet({ productId, shopId, productTotal, shopQuantity, targetQuantity }) {
  if (!Number.isSafeInteger(targetQuantity) || targetQuantity < 0) {
    throw new Error("The target stock must be a non-negative whole number.");
  }
  return planShopStockDelta({
    productId, shopId, productTotal, shopQuantity, delta: targetQuantity - shopQuantity,
  });
}

export function planShopTransfer({ sourceQuantity, destinationQuantity, quantity }) {
  if (![sourceQuantity, destinationQuantity, quantity].every(validQuantity)) {
    throw new Error("Transfer quantities must be non-negative whole numbers.");
  }
  if (quantity < 1 || quantity > sourceQuantity) {
    throw new Error("The transfer quantity must be positive and no greater than source stock.");
  }
  const destinationAfter = destinationQuantity + quantity;
  if (!Number.isSafeInteger(destinationAfter)) throw new Error("The destination stock is too large.");
  return { sourceAfter: sourceQuantity - quantity, destinationAfter };
}

export function planStockReconciliation(products = [], stockRows = [], batchSize = 400) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 450) {
    throw new RangeError("Batch size must be from 1 to 450 product writes.");
  }
  const productsById = new Map(products.map((product) => [String(product.id), product]));
  const totals = new Map();
  const breakdowns = new Map();
  const orphans = [];
  for (const row of stockRows) {
    const productId = String(row.productId || "");
    const quantity = row.quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new Error(`Stock row ${row.id || "unknown"} has an invalid quantity.`);
    }
    if (!productsById.has(productId)) {
      orphans.push(row);
      continue;
    }
    totals.set(productId, (totals.get(productId) || 0) + quantity);
    const list = breakdowns.get(productId) || [];
    list.push({ shopId: row.shopId || "", quantity });
    breakdowns.set(productId, list);
  }
  const mismatches = products.flatMap((product) => {
    const computedTotal = totals.get(String(product.id)) || 0;
    const computedInStock = computedTotal > 0;
    if (product.stockQuantity === computedTotal && product.inStock === computedInStock) return [];
    return [{
      product,
      currentTotal: product.stockQuantity,
      currentInStock: product.inStock,
      computedTotal,
      computedInStock,
      shops: breakdowns.get(String(product.id)) || [],
    }];
  });
  const batches = [];
  for (let offset = 0; offset < mismatches.length; offset += batchSize) {
    batches.push(mismatches.slice(offset, offset + batchSize));
  }
  return { mismatches, orphans, batches };
}

export function isReconciledAvailable(product) {
  return isProductAvailable(product);
}
