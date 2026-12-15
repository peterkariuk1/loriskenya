import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db } from "../../firebase/firebaseConfig.js";
import { invalidateProducts } from "./productStore.js";
import {
  loadStockReconciliation,
  RECONCILE_PRODUCTS_PER_BATCH,
} from "./stockReconciliation.js";
import { writeStockReconciliationBatch } from "./stockService.js";

const isValidQuantity = (value) => Number.isSafeInteger(value) && value >= 0;

export function buildShopStockResetPreview({ products = [], stockRows = [], shopIds = [] } = {}) {
  const selectedShops = new Set(shopIds);
  const productsById = new Map(products.map((product) => [String(product.id), product]));
  const totalsByProduct = new Map();
  const selectedTotalsByProduct = new Map();
  const changes = [];
  let unitsToZero = 0;
  let allStockUnits = 0;

  stockRows.forEach((row) => {
    const quantity = row.quantity;
    if (!isValidQuantity(quantity)) {
      throw new Error(`Stock row ${row.id || "unknown"} has an invalid quantity.`);
    }
    const productId = String(row.productId || "");
    const shopId = String(row.shopId || "");
    totalsByProduct.set(productId, (totalsByProduct.get(productId) || 0) + quantity);
    allStockUnits += quantity;

    if (!selectedShops.has(shopId) || quantity === 0) return;
    if (!row.id || !shopId || !productId || row.id !== `${shopId}__${productId}`) {
      throw new Error(`Selected stock row ${row.id || "unknown"} has an invalid shop/product ID.`);
    }
    const product = productsById.get(productId) || null;
    const change = {
      stockId: row.id,
      shopId,
      shopName: row.shopName || "Unknown shop",
      productId,
      productName: product?.name || row.productName || "Orphan stock record",
      productImage: product?.image || product?.imageUrl || product?.img || "",
      quantity,
      hasProduct: Boolean(product),
    };
    changes.push(change);
    selectedTotalsByProduct.set(productId, (selectedTotalsByProduct.get(productId) || 0) + quantity);
    unitsToZero += quantity;
  });

  const aggregateChanges = products.flatMap((product) => {
    const currentTotal = totalsByProduct.get(String(product.id)) || 0;
    const computedAfterReset = currentTotal - (selectedTotalsByProduct.get(String(product.id)) || 0);
    return product.stockQuantity !== computedAfterReset || product.inStock !== (computedAfterReset > 0)
      ? [{
        productId: String(product.id),
        productName: product.name || "Unnamed product",
        currentAggregate: product.stockQuantity,
        computedBeforeReset: currentTotal,
        computedAfterReset,
      }]
      : [];
  });

  return {
    changes,
    unitsToZero,
    unitsRemaining: allStockUnits - unitsToZero,
    productsAffected: new Set(changes.map((change) => change.productId)).size,
    stockRecordsToZero: changes.length,
    aggregateChanges,
    orphanRecords: changes.filter((change) => !change.hasProduct),
  };
}

export async function resetShopStockRow(change) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Your sign-in session could not be verified.");

  const stockRef = doc(db, "shop_stock", change.stockId);
  const productRef = doc(db, "products", change.productId);
  const movementRef = doc(collection(db, "stock_movements"));

  const result = await runTransaction(db, async (transaction) => {
    const [stockSnapshot, productSnapshot] = await Promise.all([
      transaction.get(stockRef),
      transaction.get(productRef),
    ]);
    if (!stockSnapshot.exists()) return { skipped: true, quantity: 0 };

    const stock = stockSnapshot.data();
    const previousQty = stock.quantity;
    if (!isValidQuantity(previousQty)) {
      throw new Error(`Stock row ${change.stockId} has an invalid quantity.`);
    }
    if (previousQty === 0) return { skipped: true, quantity: 0 };

    const product = productSnapshot.exists() ? productSnapshot.data() : null;
    if (product && !isValidQuantity(product.stockQuantity)) {
      throw new Error(`Product ${change.productName} has an invalid aggregate stock quantity.`);
    }
    const productTotal = product ? product.stockQuantity : 0;
    const timestamp = serverTimestamp();

    transaction.update(stockRef, {
      quantity: 0,
      updatedAt: timestamp,
      updatedBy: uid,
      lastOperationType: "stock_reset",
      lastOperationId: movementRef.id,
    });
    transaction.set(movementRef, {
      shopId: change.shopId,
      shopName: change.shopName,
      productId: change.productId,
      productName: product?.name || change.productName,
      change: 0 - previousQty,
      previousQty,
      newQty: 0,
      productTotalBefore: productTotal,
      productTotalAfter: productTotal,
      type: "stock_reset",
      note: "Super-admin stock reset to zero; product aggregate reconciled after reset.",
      createdBy: uid,
      createdAt: timestamp,
      operationId: movementRef.id,
    });
    return { skipped: false, quantity: previousQty };
  });

  return result;
}

export async function reconcileStockAfterReset() {
  const initial = await loadStockReconciliation();
  let writes = 0;
  for (const batch of initial.plan.batches) {
    await writeStockReconciliationBatch(batch);
    writes += batch.length;
  }
  invalidateProducts();
  const verified = await loadStockReconciliation();
  return {
    writes,
    batchCount: Math.ceil(writes / RECONCILE_PRODUCTS_PER_BATCH),
    remainingMismatches: verified.plan.mismatches.length,
    orphanRows: verified.plan.orphans.length,
  };
}
