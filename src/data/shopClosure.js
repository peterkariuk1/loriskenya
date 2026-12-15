import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { auth, db } from "../../firebase/firebaseConfig.js";
import { applyStockDeltaInTransaction, applyTransferInTransaction, invalidateProductsAfterStockChange } from "./stockService.js";
import { createShopDeletionPlan, getPendingShopClosureItems } from "../utils/shopDeletion.js";

const WORK_ITEMS_PER_BATCH = 5;
const CLEANUP_WRITES_PER_BATCH = 100;
const validQuantity = (value) => (
  typeof value === "number"
  && Number.isSafeInteger(value)
  && value >= 0
);

const closureRefFor = (shopId) => doc(db, "shop_closures", shopId);
const closureItemsRefFor = (shopId) => collection(db, "shop_closures", shopId, "items");

const asRows = (snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));

const samePlan = (left, right) => (
  left.option === right.option
  && left.destinationShopId === right.destinationShopId
  && left.products.length === right.products.length
  && left.products.every((product, index) => (
    product.productId === right.products[index].productId
    && product.quantity === right.products[index].quantity
    && product.destinationBefore === right.products[index].destinationBefore
    && product.productTotalBefore === right.products[index].productTotalBefore
  ))
);

async function loadCurrentPlan(closure, destinationShop) {
  const shopIds = closure.option === "transfer"
    ? [closure.sourceShopId, closure.destinationShopId]
    : [closure.sourceShopId];
  const [stockSnapshot, productsSnapshot] = await Promise.all([
    getDocs(query(collection(db, "shop_stock"), where("shopId", "in", shopIds))),
    getDocs(collection(db, "products")),
  ]);
  const currentShop = {
    id: closure.sourceShopId,
    name: closure.sourceShopName,
    isMain: false,
  };
  return createShopDeletionPlan({
    shop: currentShop,
    option: closure.option,
    destinationShop,
    stockRows: asRows(stockSnapshot),
    products: asRows(productsSnapshot),
  });
}

async function seedClosureItems(closure, plan, uid) {
  const existingSnapshot = await getDocs(closureItemsRefFor(closure.sourceShopId));
  const existingIds = new Set(existingSnapshot.docs.map((item) => item.id));
  const missing = plan.products.filter((item) => !existingIds.has(item.productId));
  for (let offset = 0; offset < missing.length; offset += WORK_ITEMS_PER_BATCH) {
    const batchItems = missing.slice(offset, offset + WORK_ITEMS_PER_BATCH);
    const batch = writeBatch(db);
    batchItems.forEach((item) => {
      batch.set(doc(db, "shop_closures", closure.sourceShopId, "items", item.productId), {
        productId: item.productId,
        productName: item.productName,
        productImage: item.productImage,
        quantity: item.quantity,
        status: "pending",
        sourceMovementId: doc(collection(db, "stock_movements")).id,
        destinationMovementId: doc(collection(db, "stock_movements")).id,
        transferId: doc(collection(db, "stock_transfers")).id,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
}

async function startClosure({ shop, plan, uid, actorName }) {
  const closureRef = closureRefFor(shop.id);
  const shopRef = doc(db, "shops", shop.id);
  const directoryRef = doc(db, "shop_directory", shop.id);
  const closureData = {
    sourceShopId: shop.id,
    sourceShopName: shop.name,
    option: plan.option,
    destinationShopId: plan.destinationShopId,
    destinationShopName: plan.destinationShopName,
    phase: "preparing",
    totalProducts: plan.totalProducts,
    totalUnits: plan.totalUnits,
    completedProducts: 0,
    createdBy: uid,
    createdByName: actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await runTransaction(db, async (transaction) => {
    const [shopSnapshot, directorySnapshot, closureSnapshot] = await Promise.all([
      transaction.get(shopRef),
      transaction.get(directoryRef),
      transaction.get(closureRef),
    ]);
    if (closureSnapshot.exists()) {
      if (closureSnapshot.data().phase === "complete") {
        throw new Error("This shop already has a completed deletion record.");
      }
      return;
    }
    if (!shopSnapshot.exists() || !directorySnapshot.exists()) {
      throw new Error("The shop or its directory record no longer exists.");
    }
    const currentShop = shopSnapshot.data();
    if (currentShop.isMain === true) {
      throw new Error("The main shop cannot be deleted. Mark another shop as main first.");
    }
    if (currentShop.status === "closing") {
      throw new Error("This shop is already marked closing but has no resumable deletion plan.");
    }
    transaction.update(shopRef, {
      active: false,
      status: "closing",
      updatedAt: serverTimestamp(),
    });
    transaction.update(directoryRef, { active: false });
    transaction.set(closureRef, closureData);
  });
}

async function processClosureItem(shopId, itemId, uid) {
  const closureRef = closureRefFor(shopId);
  const itemRef = doc(db, "shop_closures", shopId, "items", itemId);

  const processed = await runTransaction(db, async (transaction) => {
    const [closureSnapshot, itemSnapshot] = await Promise.all([
      transaction.get(closureRef),
      transaction.get(itemRef),
    ]);
    if (!closureSnapshot.exists() || !itemSnapshot.exists()) {
      throw new Error("The closure plan or product work item no longer exists.");
    }
    const closure = closureSnapshot.data();
    const item = itemSnapshot.data();
    if (item.status === "processed") return false;
    if (closure.phase !== "processing") throw new Error("The shop closure is not in its processing phase.");

    const sourceRef = doc(db, "shop_stock", `${shopId}__${item.productId}`);
    const productRef = doc(db, "products", item.productId);
    const destinationRef = closure.option === "transfer"
      ? doc(db, "shop_stock", `${closure.destinationShopId}__${item.productId}`)
      : null;
    const [sourceSnapshot, productSnapshot, destinationSnapshot] = await Promise.all([
      transaction.get(sourceRef),
      transaction.get(productRef),
      destinationRef ? transaction.get(destinationRef) : Promise.resolve(null),
    ]);
    if (!sourceSnapshot.exists() || !productSnapshot.exists()) {
      throw new Error(`Stock or product ${item.productName} disappeared during closure.`);
    }
    const sourceBefore = sourceSnapshot.data().quantity;
    if (sourceBefore !== item.quantity) {
      throw new Error(`Stock for ${item.productName} changed after the shop was locked.`);
    }
    const product = productSnapshot.data();
    const productTotalBefore = Number(product.stockQuantity) || 0;
    if (!Number.isSafeInteger(productTotalBefore) || productTotalBefore < 0) {
      throw new Error(`The public stock total for ${item.productName} is invalid.`);
    }
    if (closure.option === "remove" && productTotalBefore < item.quantity) {
      throw new Error(`The public stock total for ${item.productName} is lower than the shop stock.`);
    }

    const timestamp = serverTimestamp();
    const note = `Shop ${closure.sourceShopName} deleted`;
    const sourceMovementRef = doc(db, "stock_movements", item.sourceMovementId);
    if (closure.option === "remove") {
      const stockPlan = applyStockDeltaInTransaction(transaction, {
        productRef,
        stockRef: sourceRef,
        productSnapshot,
        stockSnapshot: sourceSnapshot,
        productId: item.productId,
        shopId,
        delta: -item.quantity,
        operationType: "shop_closure",
        operationId: item.sourceMovementId,
        stockOperationId: item.sourceMovementId,
        productFields: { stockOperationType: "shop_closure", stockOperationId: shopId },
        uid,
        timestamp,
      });
      const productTotalAfter = stockPlan.nextProductTotal;
      transaction.set(sourceMovementRef, {
        shopId,
        shopName: closure.sourceShopName,
        productId: item.productId,
        productName: item.productName,
        change: -item.quantity,
        previousQty: sourceBefore,
        newQty: 0,
        productTotalBefore,
        productTotalAfter,
        type: "shop_deleted_removed",
        note,
        createdBy: uid,
        createdAt: timestamp,
        operationId: item.sourceMovementId,
      });
      transaction.update(itemRef, {
        status: "processed",
        sourceBefore,
        sourceAfter: 0,
        productTotalBefore,
        productTotalAfter,
        processedAt: timestamp,
      });
    } else {
      const destinationBefore = destinationSnapshot.exists()
        ? destinationSnapshot.data().quantity
        : 0;
      if (!Number.isSafeInteger(destinationBefore) || destinationBefore < 0) {
        throw new Error(`Destination stock for ${item.productName} is invalid.`);
      }
      const transferPlan = applyTransferInTransaction(transaction, {
        sourceRef,
        destinationRef,
        sourceSnapshot,
        destinationSnapshot,
        sourceShopId: shopId,
        destinationShopId: closure.destinationShopId,
        productId: item.productId,
        quantity: item.quantity,
        operationId: item.transferId,
        sourceOperationType: "transfer_out",
        destinationOperationType: "transfer_in",
        uid,
        timestamp,
      });
      const destinationAfter = transferPlan.destinationAfter;
      const transferRef = doc(db, "stock_transfers", item.transferId);
      const destinationMovementRef = doc(db, "stock_movements", item.destinationMovementId);
      transaction.set(transferRef, {
        productId: item.productId,
        productName: item.productName,
        fromShopId: shopId,
        fromShopName: closure.sourceShopName,
        toShopId: closure.destinationShopId,
        toShopName: closure.destinationShopName,
        quantity: item.quantity,
        note,
        createdBy: uid,
        createdByName: closure.createdByName || uid,
        createdAt: timestamp,
        fromBefore: sourceBefore,
        fromAfter: 0,
        toBefore: destinationBefore,
        toAfter: destinationAfter,
        fromMovementId: item.sourceMovementId,
        toMovementId: item.destinationMovementId,
        closureId: shopId,
      });
      transaction.set(sourceMovementRef, {
        shopId,
        shopName: closure.sourceShopName,
        productId: item.productId,
        productName: item.productName,
        change: -item.quantity,
        previousQty: sourceBefore,
        newQty: 0,
        productTotalBefore,
        productTotalAfter: productTotalBefore,
        type: "transfer_out",
        note,
        createdBy: uid,
        createdAt: timestamp,
        operationId: item.transferId,
      });
      transaction.set(destinationMovementRef, {
        shopId: closure.destinationShopId,
        shopName: closure.destinationShopName,
        productId: item.productId,
        productName: item.productName,
        change: item.quantity,
        previousQty: destinationBefore,
        newQty: destinationAfter,
        productTotalBefore,
        productTotalAfter: productTotalBefore,
        type: "transfer_in",
        note,
        createdBy: uid,
        createdAt: timestamp,
        operationId: item.transferId,
      });
      transaction.update(itemRef, {
        status: "processed",
        sourceBefore,
        sourceAfter: 0,
        destinationBefore,
        destinationAfter,
        productTotalBefore,
        productTotalAfter: productTotalBefore,
        processedAt: timestamp,
      });
    }
    transaction.update(closureRef, {
      completedProducts: increment(1),
      updatedAt: timestamp,
    });
    return true;
  });
  if (processed) invalidateProductsAfterStockChange();
  return processed;
}

async function commitCleanupBatches(references, commitSize = CLEANUP_WRITES_PER_BATCH) {
  for (let offset = 0; offset < references.length; offset += commitSize) {
    const batch = writeBatch(db);
    references.slice(offset, offset + commitSize).forEach((reference) => batch.delete(reference));
    await batch.commit();
  }
}

async function setClosurePhase(shopId, phase, extra = {}) {
  await updateDoc(closureRefFor(shopId), {
    phase,
    ...extra,
    updatedAt: serverTimestamp(),
  });
}

async function finalizeClosure(shopId, onProgress) {
  const closureRef = closureRefFor(shopId);
  const closureSnapshot = await getDoc(closureRef);
  if (!closureSnapshot.exists()) throw new Error("The shop closure plan no longer exists.");
  const closure = closureSnapshot.data();

  const stockSnapshot = await getDocs(query(collection(db, "shop_stock"), where("shopId", "==", shopId)));
  const stockRows = asRows(stockSnapshot);
  for (let offset = 0; offset < stockRows.length; offset += CLEANUP_WRITES_PER_BATCH) {
    const batchRows = stockRows.slice(offset, offset + CLEANUP_WRITES_PER_BATCH);
    const batch = writeBatch(db);
    batchRows.forEach((row) => batch.delete(doc(db, "shop_stock", row.id)));
    await batch.commit();
    onProgress?.({
      phase: "finalizing",
      processed: Math.min(offset + batchRows.length, stockRows.length),
      total: stockRows.length,
      label: "Removing closed-shop stock records",
    });
  }

  const [remainingSourceStock, allStockSnapshot, productsSnapshot, destinationSnapshot, itemsSnapshot, transferSnapshot, shopSnapshot, directorySnapshot] = await Promise.all([
    getDocs(query(collection(db, "shop_stock"), where("shopId", "==", shopId))),
    getDocs(collection(db, "shop_stock")),
    getDocs(collection(db, "products")),
    closure.option === "transfer"
      ? getDocs(query(collection(db, "shop_stock"), where("shopId", "==", closure.destinationShopId)))
      : Promise.resolve(null),
    getDocs(closureItemsRefFor(shopId)),
    closure.option === "transfer"
      ? getDocs(query(collection(db, "stock_transfers"), where("closureId", "==", shopId)))
      : Promise.resolve(null),
    getDoc(doc(db, "shops", shopId)),
    getDoc(doc(db, "shop_directory", shopId)),
  ]);

  const totalsByProduct = new Map();
  const invalidStockRows = [];
  allStockSnapshot.docs.forEach((stockDoc) => {
    const data = stockDoc.data();
    if (!validQuantity(data.quantity) || typeof data.productId !== "string") {
      invalidStockRows.push(stockDoc.id);
      return;
    }
    totalsByProduct.set(data.productId, (totalsByProduct.get(data.productId) || 0) + data.quantity);
  });
  const productMismatches = productsSnapshot.docs.flatMap((productDoc) => {
    const data = productDoc.data();
    const expected = validQuantity(data.stockQuantity) ? data.stockQuantity : 0;
    const actual = totalsByProduct.get(productDoc.id) || 0;
    return expected === actual ? [] : [productDoc.id];
  });
  const workItems = asRows(itemsSnapshot);
  const pendingItems = getPendingShopClosureItems(workItems);
  const destinationIds = new Set((destinationSnapshot?.docs || []).map((item) => item.id));
  const missingDestinationItems = closure.option === "transfer"
    ? workItems.filter((item) => !destinationIds.has(`${closure.destinationShopId}__${item.productId}`))
    : [];
  const transferCount = transferSnapshot?.size || 0;
  const verification = {
    sourceStockDocumentsRemaining: remainingSourceStock.size,
    shopDocumentRemaining: shopSnapshot.exists(),
    directoryDocumentRemaining: directorySnapshot.exists(),
    shopDirectoryPairMismatch: shopSnapshot.exists() !== directorySnapshot.exists(),
    pendingProducts: pendingItems.length,
    invalidStockDocuments: invalidStockRows.length,
    productTotalMismatches: productMismatches.length,
    destinationProductsMissing: missingDestinationItems.length,
    transferDocuments: transferCount,
    transferDocumentsExpected: closure.option === "transfer" ? workItems.length : 0,
    currentDestinationStockDocuments: destinationSnapshot?.size || 0,
  };
  const checksFailedBeforeShopDelete = (
    verification.sourceStockDocumentsRemaining > 0
    || verification.shopDirectoryPairMismatch
    || verification.pendingProducts > 0
    || verification.invalidStockDocuments > 0
    || verification.productTotalMismatches > 0
    || verification.destinationProductsMissing > 0
    || verification.transferDocuments !== verification.transferDocumentsExpected
  );

  if (checksFailedBeforeShopDelete) {
    await updateDoc(closureRef, {
      verification,
      lastError: "Pre-deletion verification found one or more inconsistencies.",
      updatedAt: serverTimestamp(),
    });
    throw new Error(
      `Pre-deletion verification found ${verification.productTotalMismatches} product-total mismatches, `
      + `${verification.sourceStockDocumentsRemaining} source stock rows remaining, and ${verification.pendingProducts} unprocessed products. `
      + "The shop records were retained so the issue can be investigated before final deletion.",
    );
  }

  const assignedUsers = await getDocs(query(collection(db, "users"), where("shopId", "==", shopId)));
  const userRows = asRows(assignedUsers);
  for (let offset = 0; offset < userRows.length; offset += CLEANUP_WRITES_PER_BATCH) {
    const batch = writeBatch(db);
    userRows.slice(offset, offset + CLEANUP_WRITES_PER_BATCH).forEach((user) => {
      batch.update(doc(db, "users", user.id), {
        role: "customer",
        shopId: deleteField(),
      });
    });
    await batch.commit();
    onProgress?.({
      phase: "finalizing",
      processed: Math.min(offset + CLEANUP_WRITES_PER_BATCH, userRows.length),
      total: userRows.length,
      label: "Returning assigned admins to customer accounts",
    });
  }

  if (shopSnapshot.exists() && directorySnapshot.exists()) {
    await commitCleanupBatches([
      doc(db, "shops", shopId),
      doc(db, "shop_directory", shopId),
    ], 2);
  }
  const [shopAfterCleanup, directoryAfterCleanup] = await Promise.all([
    getDoc(doc(db, "shops", shopId)),
    getDoc(doc(db, "shop_directory", shopId)),
  ]);
  verification.shopDocumentRemaining = shopAfterCleanup.exists();
  verification.directoryDocumentRemaining = directoryAfterCleanup.exists();
  const failed = (
    verification.shopDocumentRemaining
    || verification.directoryDocumentRemaining
    || verification.shopDirectoryPairMismatch
    || verification.sourceStockDocumentsRemaining > 0
    || verification.pendingProducts > 0
    || verification.invalidStockDocuments > 0
    || verification.productTotalMismatches > 0
    || verification.destinationProductsMissing > 0
    || verification.transferDocuments !== verification.transferDocumentsExpected
  );
  await updateDoc(closureRef, {
    verification,
    ...(failed ? { lastError: "Final verification found one or more inconsistencies." } : {}),
    ...(!failed ? { phase: "complete", completedAt: serverTimestamp(), lastError: "" } : {}),
    updatedAt: serverTimestamp(),
  });
  if (failed) {
    throw new Error(
      `Shop cleanup finished, but final verification found ${verification.productTotalMismatches} product-total mismatches, `
      + `${verification.sourceStockDocumentsRemaining} source stock rows remaining, and ${verification.pendingProducts} unprocessed products.`,
    );
  }
  return {
    phase: "complete",
    ...verification,
    totalUnitsHandled: closure.totalUnits,
    productsHandled: workItems.length,
    option: closure.option,
    destinationShopName: closure.destinationShopName || "",
  };
}

export async function runShopClosure({
  shop,
  plan: expectedPlan,
  destinationShop,
  actorName,
  onProgress,
} = {}) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Your sign-in session could not be verified.");
  if (!shop?.id) throw new Error("Select a shop before starting deletion.");

  await startClosure({ shop, plan: expectedPlan, uid, actorName });
  const closureRef = closureRefFor(shop.id);
  let closureSnapshot = await getDoc(closureRef);
  if (!closureSnapshot.exists()) throw new Error("The closure plan was not saved.");
  let closure = { id: shop.id, ...closureSnapshot.data() };

  if (closure.phase !== "complete" && closure.option === "transfer" && (
    !destinationShop
    || destinationShop.id !== closure.destinationShopId
    || destinationShop.active !== true
    || destinationShop.name !== closure.destinationShopName
  )) {
    throw new Error("The planned destination must be active and retain its original name before deletion can resume.");
  }

  if (closure.phase === "preparing") {
    const currentPlan = await loadCurrentPlan(closure, destinationShop);
    if (!samePlan(expectedPlan, currentPlan)) {
      await updateDoc(closureRef, {
        totalProducts: currentPlan.totalProducts,
        totalUnits: currentPlan.totalUnits,
        updatedAt: serverTimestamp(),
      });
      throw new Error("Stock changed while the shop was being locked. The shop remains closed; reload and confirm the updated stock summary.");
    }
    await seedClosureItems(closure, currentPlan, uid);
    await updateDoc(closureRef, {
      totalProducts: currentPlan.totalProducts,
      totalUnits: currentPlan.totalUnits,
      phase: "processing",
      updatedAt: serverTimestamp(),
    });
    closure = { ...closure, ...currentPlan, phase: "processing" };
  }

  if (closure.phase === "processing") {
    const itemsSnapshot = await getDocs(closureItemsRefFor(shop.id));
    const pending = getPendingShopClosureItems(asRows(itemsSnapshot));
    for (let offset = 0; offset < pending.length; offset += WORK_ITEMS_PER_BATCH) {
      const batchItems = pending.slice(offset, offset + WORK_ITEMS_PER_BATCH);
      for (let index = 0; index < batchItems.length; index += 1) {
        const item = batchItems[index];
        try {
          await processClosureItem(shop.id, item.id, uid);
        } catch (error) {
          const batchNumber = Math.floor(offset / WORK_ITEMS_PER_BATCH) + 1;
          const failure = new Error(
            `Closure batch ${batchNumber} stopped at ${item.productName} (${error.code || "unknown-error"}): ${error.message}`,
          );
          failure.code = error.code || "shop-closure-batch-failed";
          throw failure;
        }
      }
      onProgress?.({
        phase: "processing",
        processed: Math.min(offset + batchItems.length, pending.length),
        total: pending.length,
        label: `Processed ${Math.min(offset + batchItems.length, pending.length)} of ${pending.length} stock products`,
      });
    }
    await setClosurePhase(shop.id, "finalizing");
  }

  closureSnapshot = await getDoc(closureRef);
  closure = { id: shop.id, ...closureSnapshot.data() };
  if (closure.phase !== "finalizing") {
    if (closure.phase === "complete") {
      return { phase: "complete", ...closure.verification, productsHandled: closure.totalProducts };
    }
    throw new Error(`Cannot resume shop deletion from phase "${closure.phase}".`);
  }
  return finalizeClosure(shop.id, onProgress);
}

export async function loadShopClosures() {
  const snapshot = await getDocs(collection(db, "shop_closures"));
  return asRows(snapshot);
}

export async function loadShopDeletionData(shopId, destinationShopId = "") {
  const shopIds = [shopId, destinationShopId].filter(Boolean);
  const [stockSnapshot, productsSnapshot] = await Promise.all([
    getDocs(query(collection(db, "shop_stock"), where("shopId", "in", shopIds))),
    getDocs(collection(db, "products")),
  ]);
  return {
    stockRows: asRows(stockSnapshot),
    products: asRows(productsSnapshot),
  };
}

export { CLEANUP_WRITES_PER_BATCH, WORK_ITEMS_PER_BATCH };
