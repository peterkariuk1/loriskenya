import { planShopStockDelta, planShopTransfer } from "../utils/stockAggregate.js";
import { addDoc, collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "../../firebase/firebaseConfig.js";
import { invalidateProducts } from "./productStore.js";

export const MAX_POS_DISTINCT_PRODUCTS_PER_TRANSACTION = 17;

const quantityOrZero = (snapshot) => (snapshot?.exists() ? snapshot.data().quantity : 0);

// Call only from a Firestore transaction after all needed reads have completed.
export function applyStockDeltaInTransaction(transaction, {
  productRef,
  stockRef,
  productSnapshot,
  stockSnapshot,
  productId,
  shopId,
  delta,
  operationType,
  operationId,
  stockOperationId = operationId,
  stockFields = {},
  productFields = {},
  uid,
  timestamp,
}) {
  if (!productSnapshot?.exists()) throw new Error("The product no longer exists.");
  const currentProductTotal = productSnapshot.data().stockQuantity;
  const currentShopQuantity = quantityOrZero(stockSnapshot);
  const plan = planShopStockDelta({
    productId,
    shopId,
    productTotal: currentProductTotal,
    shopQuantity: currentShopQuantity,
    delta,
    operationId,
    lastOperationId: stockSnapshot?.exists() ? stockSnapshot.data().lastOperationId : undefined,
  });
  if (plan.alreadyApplied) return plan;
  transaction.update(productRef, {
    stockQuantity: plan.nextProductTotal,
    inStock: plan.inStock,
    updatedAt: timestamp,
    ...productFields,
  });
  transaction.set(stockRef, {
    shopId,
    productId,
    quantity: plan.nextShopQuantity,
    updatedAt: timestamp,
    updatedBy: uid,
    lastOperationType: operationType,
    lastOperationId: stockOperationId,
    ...stockFields,
  });
  return plan;
}

export function applyStockSetInTransaction(transaction, options) {
  const currentShopQuantity = quantityOrZero(options.stockSnapshot);
  const targetQuantity = options.targetQuantity;
  if (!Number.isSafeInteger(targetQuantity) || targetQuantity < 0) {
    throw new Error("The target stock must be a non-negative whole number.");
  }
  return applyStockDeltaInTransaction(transaction, {
    ...options,
    delta: targetQuantity - currentShopQuantity,
    operationType: options.operationType || "adjustment",
  });
}

export function applySaleInTransaction(transaction, { quantity, ...options }) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Sale quantity must be a positive whole number.");
  return applyStockDeltaInTransaction(transaction, { ...options, delta: -quantity, operationType: "sale" });
}

export function applyStockAddInTransaction(transaction, { quantity, ...options }) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Added quantity must be a positive whole number.");
  return applyStockDeltaInTransaction(transaction, { ...options, delta: quantity, operationType: "adjustment" });
}

export function applyStockRemovalInTransaction(transaction, { quantity, ...options }) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Removed quantity must be a positive whole number.");
  return applyStockDeltaInTransaction(transaction, { ...options, delta: -quantity, operationType: "adjustment" });
}

// Transfers preserve the aggregate and never write the product document.
export function applyTransferInTransaction(transaction, {
  sourceRef,
  destinationRef,
  sourceSnapshot,
  destinationSnapshot,
  sourceShopId,
  destinationShopId,
  productId,
  quantity,
  operationId,
  sourceOperationType = "transfer_out",
  destinationOperationType = "transfer_in",
  uid,
  timestamp,
}) {
  if (!sourceSnapshot?.exists()) throw new Error("The source stock record no longer exists.");
  const plan = planShopTransfer({
    sourceQuantity: sourceSnapshot.data().quantity,
    destinationQuantity: quantityOrZero(destinationSnapshot),
    quantity,
  });
  transaction.set(sourceRef, {
    shopId: sourceShopId, productId, quantity: plan.sourceAfter,
    updatedAt: timestamp, updatedBy: uid,
    lastOperationType: sourceOperationType, lastOperationId: operationId,
  });
  transaction.set(destinationRef, {
    shopId: destinationShopId, productId, quantity: plan.destinationAfter,
    updatedAt: timestamp, updatedBy: uid,
    lastOperationType: destinationOperationType, lastOperationId: operationId,
  });
  return plan;
}

export function seedShopStockInBatch(batch, {
  stockRef,
  productRef,
  movementRef,
  shopId,
  shopName,
  productId,
  productName,
  quantity,
  uid,
  timestamp,
}) {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new Error("Initial stock must be a non-negative whole number.");
  }
  batch.set(stockRef, {
    shopId, productId, quantity, updatedAt: timestamp, updatedBy: uid,
    lastOperationType: "migration", lastOperationId: movementRef.id,
  });
  batch.update(productRef, {
    stockQuantity: quantity,
    inStock: quantity > 0,
    updatedAt: timestamp,
  });
  batch.set(movementRef, {
    shopId, shopName, productId, productName,
    change: quantity, previousQty: 0, newQty: quantity,
    productTotalBefore: quantity, productTotalAfter: quantity,
    type: "initial_stock", note: "Initial stock migration from products.stockQuantity.",
    createdBy: uid, createdAt: timestamp, operationId: movementRef.id,
  });
}

export function invalidateProductsAfterStockChange() {
  invalidateProducts();
}

export async function createProductWithZeroStock(productData) {
  return addDoc(collection(db, "products"), {
    ...productData,
    stockQuantity: 0,
    inStock: false,
  });
}

export async function writeStockReconciliationBatch(rows) {
  if (!rows.length) return;
  const batch = writeBatch(db);
  const timestamp = serverTimestamp();
  rows.forEach(({ product, computedTotal, computedInStock }) => {
    batch.update(doc(db, "products", product.id), {
      stockQuantity: computedTotal,
      inStock: computedInStock,
      updatedAt: timestamp,
    });
  });
  await batch.commit();
  invalidateProducts();
}
