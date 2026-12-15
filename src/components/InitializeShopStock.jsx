import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { auth, db } from "../../firebase/firebaseConfig.js";
import { isSuperAdmin } from "../utils/adminAccess.js";
import { invalidateProductsAfterStockChange, seedShopStockInBatch } from "../data/stockService.js";
import { planShopStockInitialization } from "../utils/shopStockInitialization.js";
import { buildStockChangeSummary } from "../utils/stockConfirmation.js";
import { getProductImage } from "../utils/productImage.js";
import {
  buildShopStockResetPreview,
  reconcileStockAfterReset,
  resetShopStockRow,
} from "../data/shopStockReset.js";
import StockConfirmDialog from "./StockConfirmDialog.jsx";
import "../styles/stockTools.css";

const isValidStockQuantity = (value) => (
  typeof value === "number"
  && Number.isFinite(value)
  && Number.isInteger(value)
  && value >= 0
);

function InitializeShopStock({ actor }) {
  const [shops, setShops] = useState([]);
  const [selectedShopId, setSelectedShopId] = useState("");
  const [shopLoading, setShopLoading] = useState(true);
  const [shopError, setShopError] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [runError, setRunError] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const runningRef = useRef(false);
  const [resetShopIds, setResetShopIds] = useState([]);
  const [resetPreview, setResetPreview] = useState(null);
  const [resetPreviewLoading, setResetPreviewLoading] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetConfirmation, setResetConfirmation] = useState(null);
  const [resetRunning, setResetRunning] = useState(false);
  const [resetProgress, setResetProgress] = useState(null);
  const [resetResult, setResetResult] = useState(null);

  const loadShops = useCallback(async () => {
    setShopLoading(true);
    setShopError("");
    try {
      const snapshot = await getDocs(query(collection(db, "shops"), orderBy("name")));
      const nextShops = snapshot.docs.map((shopDoc) => ({
        id: shopDoc.id,
        ...shopDoc.data(),
      }));
      setShops(nextShops);
      setSelectedShopId((current) => (
        nextShops.some((shop) => shop.id === current)
          ? current
          : (
            nextShops.find((shop) => shop.isMain === true && shop.active === true)
            || nextShops.find((shop) => shop.name?.trim().toLowerCase() === "cbd" && shop.active === true)
          )?.id || ""
      ));
    } catch (error) {
      setShopError(`Could not load shops (${error.code || "unknown error"}).`);
    } finally {
      setShopLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isSuperAdmin(actor?.profile)) loadShops();
  }, [actor?.profile, loadShops]);

  const selectedShop = useMemo(
    () => shops.find((shop) => shop.id === selectedShopId) || null,
    [shops, selectedShopId],
  );
  const mainShop = shops.find((shop) => shop.isMain === true && shop.active === true) || null;
  const resettableShops = shops.filter((shop) => shop.status !== "closing");

  const handleSetMainShop = async () => {
    if (!selectedShop || selectedShop.active !== true) return;
    const changedShops = shops.filter((shop) => (
      shop.id === selectedShop.id || shop.isMain === true
    ));
    if (changedShops.length > 9) {
      setShopError("The rules access-call limit permits updating at most 9 shop/directory pairs at once. Correct extra main-shop flags before retrying.");
      return;
    }

    setShopLoading(true);
    setShopError("");
    try {
      const batch = writeBatch(db);
      const timestamp = serverTimestamp();
      changedShops.forEach((shop) => {
        const isMain = shop.id === selectedShop.id;
        batch.update(doc(db, "shops", shop.id), { isMain, updatedAt: timestamp });
        batch.set(doc(db, "shop_directory", shop.id), {
          shopId: shop.id,
          name: shop.name,
          active: shop.active === true,
        }, { merge: true });
      });
      await batch.commit();
      setPreview(null);
      setConfirmation(null);
      await loadShops();
    } catch (error) {
      setShopError(`Could not set the main shop (${error.code || "unknown error"}).`);
      setShopLoading(false);
    }
  };

  const loadPreview = async () => {
    if (!selectedShop || selectedShop.active !== true || selectedShop.isMain !== true) return;
    setPreviewLoading(true);
    setRunError("");
    setPreview(null);
    setResult(null);
    setProgress(null);
    setConfirmation(null);
    try {
      if (!isSuperAdmin(actor?.profile)) {
        throw new Error("The current profile is not authorized as a super admin.");
      }
      const [productSnapshot, stockSnapshot] = await Promise.all([
        getDocs(collection(db, "products")),
        getDocs(collection(db, "shop_stock")),
      ]);
      const stockRows = stockSnapshot.docs.map((stockDoc) => ({ id: stockDoc.id, ...stockDoc.data() }));
      const products = productSnapshot.docs.map((productDoc) => ({
        id: productDoc.id,
        ...productDoc.data(),
      }));
      const plan = planShopStockInitialization({
        products,
        existingStockDocumentIds: stockSnapshot.docs.map((stockDoc) => stockDoc.id),
        existingProductIds: stockRows.map((stockRow) => stockRow.productId),
        shop: selectedShop,
      });
      setPreview({
        products,
        plan,
        stockDocumentsRead: stockSnapshot.size,
        preflightMessage: (
          "Read-only preflight verified the loaded super-admin profile, active main shop, product catalog, "
          + "and selected-shop stock query. Firestore has no client-side dry-run for create permissions; "
          + "the first batch commit is the definitive write-rule check."
        ),
      });
    } catch (error) {
      setRunError(`Could not prepare the initialization preview (${error.code || error.message || "unknown error"}).`);
    } finally {
      setPreviewLoading(false);
    }
  };

  const runInitialization = async () => {
    if (
      runningRef.current
      || !preview
      || !selectedShop
      || selectedShop.isMain !== true
    ) {
      return;
    }
    if (!auth.currentUser?.uid) {
      setRunError("Your sign-in session could not be verified. Sign in again before initializing stock.");
      return;
    }

    runningRef.current = true;
    setRunning(true);
    setRunError("");
    setResult(null);

    const failedBatches = [];
    let createdProducts = 0;
    let createdUnits = 0;
    let processedProducts = preview.plan.skips.length;
    setProgress({
      processed: processedProducts,
      total: preview.plan.totalProducts,
      currentBatch: 0,
      batchCount: preview.plan.batches.length,
    });

    try {
      for (let batchIndex = 0; batchIndex < preview.plan.batches.length; batchIndex += 1) {
        const batchPlan = preview.plan.batches[batchIndex];
        const batch = writeBatch(db);
        const timestamp = serverTimestamp();
        batchPlan.products.forEach((item) => {
          const movementRef = doc(collection(db, "stock_movements"));
          seedShopStockInBatch(batch, {
            stockRef: doc(db, "shop_stock", item.stockId),
            productRef: doc(db, "products", item.productId),
            movementRef,
            shopId: item.shopId,
            shopName: item.shopName,
            productId: item.productId,
            productName: item.productName,
            quantity: item.quantity,
            uid: auth.currentUser.uid,
            timestamp,
          });
        });

        try {
          await batch.commit();
          invalidateProductsAfterStockChange();
          createdProducts += batchPlan.products.length;
          createdUnits += batchPlan.products.reduce((sum, item) => sum + item.quantity, 0);
        } catch (error) {
          failedBatches.push({
            batchNumber: batchIndex + 1,
            productCount: batchPlan.products.length,
            productNames: batchPlan.products.map((item) => item.productName),
            writeCount: batchPlan.writeCount,
            estimatedRuleAccessCalls: batchPlan.estimatedRuleAccessCalls,
            code: error.code || "unknown-error",
            message: error.message || "The atomic batch was rejected.",
          });
        }

        processedProducts += batchPlan.products.length;
        setProgress({
          processed: processedProducts,
          total: preview.plan.totalProducts,
          currentBatch: batchIndex + 1,
          batchCount: preview.plan.batches.length,
        });
        if (failedBatches.length) break;
      }

      const [verifiedProductsSnapshot, allStockSnapshot] = await Promise.all([
        getDocs(collection(db, "products")),
        getDocs(collection(db, "shop_stock")),
      ]);
      const verifiedProducts = verifiedProductsSnapshot.docs.map((productDoc) => ({
        id: productDoc.id,
        ...productDoc.data(),
      }));
      const stockTotals = new Map();
      const invalidStockRows = [];
      allStockSnapshot.docs.forEach((stockDoc) => {
        const stock = stockDoc.data();
        if (!isValidStockQuantity(stock.quantity) || typeof stock.productId !== "string") {
          invalidStockRows.push(stockDoc.id);
          return;
        }
        stockTotals.set(stock.productId, (stockTotals.get(stock.productId) || 0) + stock.quantity);
      });

      const mismatches = verifiedProducts.flatMap((product) => {
        const expected = isValidStockQuantity(product.stockQuantity) ? product.stockQuantity : 0;
        const actual = stockTotals.get(product.id) || 0;
        return expected === actual ? [] : [{
          productId: product.id,
          productName: product.name || "Unnamed product",
          expected,
          actual,
        }];
      });

      const completedResult = {
        createdProducts,
        createdUnits,
        skippedProducts: preview.plan.skips.length,
        failedBatches,
        mismatches,
        invalidStockRows,
        verifiedProducts: verifiedProducts.length,
        stockDocuments: allStockSnapshot.size,
      };
      setResult(completedResult);
      return `Initialized ${createdProducts} products (${createdUnits.toLocaleString()} units). Failed batches: ${failedBatches.length}.`;
    } catch (error) {
      setRunError(`Initialization stopped during verification (${error.code || error.message || "unknown error"}).`);
      throw error;
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  const loadResetPreview = async () => {
    if (!resetShopIds.length || resetPreviewLoading || resetRunning) return;
    setResetPreviewLoading(true);
    setResetError("");
    setResetPreview(null);
    setResetResult(null);
    setResetConfirmation(null);
    try {
      const [productSnapshot, stockSnapshot] = await Promise.all([
        getDocs(collection(db, "products")),
        getDocs(collection(db, "shop_stock")),
      ]);
      const products = productSnapshot.docs.map((productDoc) => ({
        id: productDoc.id,
        ...productDoc.data(),
      }));
      const shopNames = new Map(shops.map((shop) => [shop.id, shop.name || "Unknown shop"]));
      const stockRows = stockSnapshot.docs.map((stockDoc) => ({
        id: stockDoc.id,
        ...stockDoc.data(),
        shopName: shopNames.get(stockDoc.data().shopId) || "Inactive or missing shop",
      }));
      const plan = buildShopStockResetPreview({ products, stockRows, shopIds: resetShopIds });
      setResetPreview({ plan, productsRead: products.length, stockRowsRead: stockRows.length });
    } catch (error) {
      setResetError(`Could not prepare the zero-stock preview (${error.code || error.message || "unknown error"}).`);
    } finally {
      setResetPreviewLoading(false);
    }
  };

  const startResetReview = () => {
    if (!resetPreview) return;
    const sampleChanges = resetPreview.plan.changes.slice(0, 25).map((change) => ({
      productId: change.productId,
      productName: change.productName,
      productImage: change.productImage || getProductImage({ id: change.productId, name: change.productName }),
      shopName: change.shopName,
      before: change.quantity,
      after: 0,
    }));
    const shopNames = resetShopIds
      .map((shopId) => shops.find((shop) => shop.id === shopId)?.name || shopId)
      .join(", ");
    setResetConfirmation(buildStockChangeSummary({
      type: "shop_deletion",
      title: `ZERO STOCK: ${resetPreview.plan.stockRecordsToZero} records across ${resetShopIds.length} shops`,
      changes: sampleChanges,
      note: `DANGER: This will permanently set ${resetPreview.plan.unitsToZero.toLocaleString()} units to zero in: ${shopNames}. Product aggregate quantities will then be recalculated from all shop stock, including shops outside this selection. This cannot be undone automatically. Review the preview and ensure no active sales or transfers are running. ${resetPreview.plan.changes.length > 25 ? `The dialog shows 25 of ${resetPreview.plan.changes.length} affected records; the preview above has the full counts.` : ""}`,
      actorName: actor?.firebaseUser?.displayName
        || actor?.profile?.name
        || actor?.profile?.email
        || auth.currentUser?.email
        || "Super admin",
      requiresAcknowledgement: true,
      acknowledgementLabel: "I understand this will zero the selected shop stock and have reviewed the full preview.",
    }));
  };

  const runStockReset = async () => {
    if (runningRef.current || !resetPreview || !resetShopIds.length) return;
    runningRef.current = true;
    setResetRunning(true);
    setResetError("");
    setResetResult(null);
    setResetProgress({ processed: 0, total: resetPreview.plan.changes.length });

    let resetRecords = 0;
    let resetUnits = 0;
    let failedChange = null;
    try {
      for (let index = 0; index < resetPreview.plan.changes.length; index += 1) {
        const change = resetPreview.plan.changes[index];
        try {
          const outcome = await resetShopStockRow(change);
          if (!outcome.skipped) {
            resetRecords += 1;
            resetUnits += outcome.quantity;
          }
        } catch (error) {
          failedChange = { change, error };
          break;
        }
        setResetProgress({ processed: index + 1, total: resetPreview.plan.changes.length });
      }

      const reconciliation = await reconcileStockAfterReset();
      const completed = {
        resetRecords,
        resetUnits,
        failedChange,
        reconciliation,
      };
      setResetResult(completed);
      if (failedChange) {
        const resetError = new Error(
          `Reset stopped at ${failedChange.change.productName} in ${failedChange.change.shopName} `
          + `(${failedChange.error.code || failedChange.error.message}). ${resetRecords} records were reset; `
          + `product aggregates were reconciled after the partial reset. Review and reload the preview before retrying.`,
        );
        resetError.code = failedChange.error.code || "unknown-error";
        throw resetError;
      }
      setResetPreview(null);
      return `Set ${resetRecords} stock records (${resetUnits.toLocaleString()} units) to zero. `
        + `Updated ${reconciliation.writes} product aggregates; remaining mismatches: ${reconciliation.remainingMismatches}.`;
    } catch (error) {
      if (!failedChange) {
        setResetError(`Stock rows were reset, but aggregate reconciliation failed (${error.code || error.message || "unknown error"}). Reload the preview before retrying.`);
      }
      throw error;
    } finally {
      runningRef.current = false;
      setResetRunning(false);
    }
  };

  if (!isSuperAdmin(actor?.profile)) {
    return <p className="stock-tool-message" role="alert">This temporary tool is available to the super admin only.</p>;
  }

  return (
    <section className="stock-tool-page">
      <header className="stock-tool-header">
        <div>
          <p className="stock-tool-eyebrow">Temporary migration utility</p>
          <h1>Initialize shop stock</h1>
          <p>Copy legacy product totals into the selected main shop. Existing shop-stock documents are never overwritten.</p>
        </div>
      </header>

      {shopError && <p className="stock-tool-message stock-tool-error" role="alert">{shopError}</p>}
      {runError && <p className="stock-tool-message stock-tool-error" role="alert">{runError}</p>}

      {shopLoading ? (
        <p className="stock-tool-message">Loading shops…</p>
      ) : (
        <section className="stock-tool-panel">
          <label className="stock-tool-field">
            <span>Main shop for initialization</span>
            <select
              value={selectedShopId}
              onChange={(event) => {
                setSelectedShopId(event.target.value);
                setPreview(null);
                setConfirmation(null);
              }}
              disabled={running}
            >
              <option value="">Select a shop</option>
              {shops.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}{shop.isMain ? " · Main" : ""}{shop.active ? "" : " · Inactive"}
                </option>
              ))}
            </select>
          </label>

          {selectedShop && selectedShop.active !== true && (
            <p className="stock-tool-message stock-tool-error">The selected shop is inactive. Activate it before initializing stock.</p>
          )}
          {selectedShop && selectedShop.active === true && selectedShop.isMain !== true && (
            <div className="stock-tool-callout">
              <p>
                No active main-shop flag is set for this shop. Set <strong>{selectedShop.name}</strong> as the main shop before continuing.
              </p>
              <button type="button" className="stock-tool-button" onClick={handleSetMainShop} disabled={shopLoading || running || resetRunning}>
                Set as main shop
              </button>
            </div>
          )}
          {mainShop && <p className="stock-tool-help">Current active main shop: {mainShop.name}.</p>}

          <div className="stock-tool-actions">
            <button
              type="button"
              className="stock-tool-button"
              onClick={loadPreview}
              disabled={!selectedShop || selectedShop.active !== true || selectedShop.isMain !== true || previewLoading || running || resetRunning}
            >
              {previewLoading ? "Loading preview…" : "Load initialization preview"}
            </button>
          </div>

          {preview && (
            <div className="stock-tool-preview">
              <h2>Preflight summary</h2>
              <p>{preview.preflightMessage}</p>
              <ul>
                <li>Products loaded: {preview.plan.totalProducts}</li>
                <li>New stock records to create: {preview.plan.creates.length}</li>
                <li>Products already initialized and skipped: {preview.plan.skips.length}</li>
                <li>Units to assign: {preview.plan.totalUnits.toLocaleString()}</li>
                <li>Writes: {preview.plan.writeCount.toLocaleString()} total, in batches of at most 5 products / 10 writes (estimated maximum 17 rules access calls)</li>
                <li>
                  Preview reads: {preview.plan.totalProducts} product documents and {preview.stockDocumentsRead} existing stock documents.
                  Verification will read products again and the full shop_stock collection.
                </li>
              </ul>
              {preview.plan.invalidQuantities.length > 0 && (
                <div className="stock-tool-warning">
                  <strong>{preview.plan.invalidQuantities.length} product quantities are invalid.</strong>
                  <p>They will initialize as zero and must be reviewed before normal stock operations.</p>
                  <ul>
                    {preview.plan.invalidQuantities.slice(0, 20).map((item) => (
                      <li key={item.productId}>{item.productName} ({item.productId}): {String(item.value ?? "missing")}</li>
                    ))}
                    {preview.plan.invalidQuantities.length > 20 && <li>And {preview.plan.invalidQuantities.length - 20} more.</li>}
                  </ul>
                </div>
              )}
              {preview.plan.skips.length > 0 && (
                <details>
                  <summary>Already initialized ({preview.plan.skips.length})</summary>
                  <ul>{preview.plan.skips.slice(0, 50).map((item) => <li key={item.stockId}>{item.productName}</li>)}</ul>
                </details>
              )}

              <button
                type="button"
                className="stock-tool-button stock-tool-danger"
                onClick={() => {
                  setConfirmation(buildStockChangeSummary({
                    type: "initialize",
                    title: `Initialize stock for ${preview.plan.creates.length} products at ${selectedShop.name}`,
                    changes: preview.plan.creates.map((item) => ({
                      productId: item.productId,
                      productName: item.productName,
                      productImage: getProductImage(
                        preview.products.find((product) => product.id === item.productId) || {},
                      ),
                      shopName: selectedShop.name,
                      before: 0,
                      after: item.quantity,
                    })),
                    note: "Pause POS sales at all shops and review this migration preview. Public product totals remain unchanged.",
                    actorName: actor?.firebaseUser?.displayName
                      || actor?.profile?.name
                      || actor?.profile?.email
                      || auth.currentUser?.email
                      || "Super admin",
                    requiresAcknowledgement: true,
                    acknowledgementLabel: "I have paused POS sales at all shops and reviewed this migration preview.",
                  }));
                }}
                disabled={running || resetRunning || preview.plan.creates.length === 0}
              >
                {running ? "Initializing…" : "Review and initialize stock"}
              </button>
            </div>
          )}

          {progress && (
            <div className="stock-tool-progress" role="status" aria-live="polite">
              <strong>Attempted {progress.processed} / {progress.total} products</strong>
              <span>Batch {progress.currentBatch} / {progress.batchCount}</span>
              <progress max={Math.max(progress.total, 1)} value={progress.processed} />
            </div>
          )}

          {result && (
            <div className={`stock-tool-result ${result.failedBatches.length || result.mismatches.length || result.invalidStockRows.length ? "stock-tool-warning" : ""}`} role="status">
              <h2>Initialization result</h2>
              <ul>
                <li>Created: {result.createdProducts} stock records ({result.createdUnits.toLocaleString()} units)</li>
                <li>Skipped: {result.skippedProducts} existing stock records</li>
                <li>Failed batches: {result.failedBatches.length}</li>
                <li>Cross-shop total mismatches: {result.mismatches.length}</li>
                <li>Invalid stock documents: {result.invalidStockRows.length}</li>
                <li>Verification read: {result.verifiedProducts} product documents and {result.stockDocuments} stock documents.</li>
              </ul>
              {result.failedBatches.length > 0 && (
                <details>
                  <summary>Failed batch details</summary>
                  <ul>{result.failedBatches.map((item) => (
                    <li key={item.batchNumber}>
                      Batch {item.batchNumber}: {item.productCount} products, {item.writeCount} writes,
                      estimated {item.estimatedRuleAccessCalls} rules access calls. {item.code}: {item.message}
                      <ul>{item.productNames.map((name, index) => <li key={`${item.batchNumber}-${index}`}>{name}</li>)}</ul>
                    </li>
                  ))}</ul>
                </details>
              )}
              {result.mismatches.length > 0 && (
                <details><summary>Products whose total differs</summary><ul>{result.mismatches.map((item) => <li key={item.productId}>{item.productName} ({item.productId}): product total {item.expected}, shop total {item.actual}</li>)}</ul></details>
              )}
              {result.invalidStockRows.length > 0 && (
                <details><summary>Invalid stock documents</summary><ul>{result.invalidStockRows.map((id) => <li key={id}>{id}</li>)}</ul></details>
              )}
            </div>
          )}
        </section>
      )}
      <section className="stock-tool-panel stock-reset-panel">
        <header className="stock-tool-section-heading">
          <p className="stock-tool-eyebrow">Destructive test tool</p>
          <h2>Re-initialize selected shop stock to zero</h2>
          <p>Select one, several, or all eligible shops. This writes an audit movement for every nonzero stock record, then recalculates product totals from all shop stock records.</p>
        </header>
        <div className="stock-reset-danger-banner" role="alert">
          <strong>Warning: this permanently removes the selected shops’ stock quantities.</strong>
          <span>Pause sales and transfers before proceeding. The preview is read-only; no changes happen until you review and confirm the second warning.</span>
        </div>
        {resettableShops.length > 0 && (
          <div className="stock-reset-shop-picker">
            <div className="stock-reset-shop-actions">
              <strong>Shops to reset</strong>
              <button
                type="button"
                className="stock-tool-secondary"
                onClick={() => {
                  setResetShopIds(resetShopIds.length === resettableShops.length ? [] : resettableShops.map((shop) => shop.id));
                  setResetPreview(null);
                  setResetResult(null);
                }}
                disabled={resetRunning || resetPreviewLoading}
              >
                {resetShopIds.length === resettableShops.length ? "Clear selection" : "Select all shops"}
              </button>
            </div>
            <div className="stock-reset-shop-list">
              {resettableShops.map((shop) => (
                <label key={shop.id} className="stock-reset-shop-option">
                  <input
                    type="checkbox"
                    checked={resetShopIds.includes(shop.id)}
                    disabled={resetRunning || resetPreviewLoading}
                    onChange={(event) => {
                      setResetShopIds((current) => event.target.checked
                        ? [...new Set([...current, shop.id])]
                        : current.filter((id) => id !== shop.id));
                      setResetPreview(null);
                      setResetResult(null);
                    }}
                  />
                  <span>{shop.name}{shop.active ? "" : " · Inactive"}</span>
                </label>
              ))}
            </div>
            <small>Shops currently closing are excluded so a stock reset cannot interrupt shop deletion.</small>
          </div>
        )}
        {resetError && <p className="stock-tool-message stock-tool-error" role="alert">{resetError}</p>}
        <div className="stock-tool-actions">
          <button
            type="button"
            className="stock-tool-button stock-tool-danger"
            onClick={loadResetPreview}
            disabled={!resetShopIds.length || resetPreviewLoading || resetRunning}
          >
            {resetPreviewLoading ? "Loading zero-stock preview…" : "Preview zero-stock reset"}
          </button>
        </div>
        {resetPreview && (
          <div className="stock-tool-preview">
            <h3>Reset preview — review before confirming</h3>
            <ul>
              <li>Selected shops: {resetShopIds.map((id) => shops.find((shop) => shop.id === id)?.name || id).join(", ")}</li>
              <li>Nonzero stock records to set to zero: {resetPreview.plan.stockRecordsToZero.toLocaleString()}</li>
              <li>Units to remove: {resetPreview.plan.unitsToZero.toLocaleString()}</li>
              <li>Units that will remain in shops outside this selection (including shops closing): {resetPreview.plan.unitsRemaining.toLocaleString()}</li>
              <li>Products with selected-shop stock: {resetPreview.plan.productsAffected.toLocaleString()}</li>
              <li>Product aggregates that will be corrected after reset: {resetPreview.plan.aggregateChanges.length.toLocaleString()}</li>
              <li>Orphan stock rows in selection: {resetPreview.plan.orphanRecords.length.toLocaleString()}</li>
              <li>Catalog scan: {resetPreview.productsRead.toLocaleString()} products and {resetPreview.stockRowsRead.toLocaleString()} shop stock records.</li>
            </ul>
            {resetPreview.plan.changes.length === 0 && resetPreview.plan.aggregateChanges.length === 0 && (
              <p className="stock-tool-help">All selected shop quantities and product aggregates are already zero or reconciled. Confirming will make no writes.</p>
            )}
            {resetPreview.plan.changes.length > 0 && (
              <details className="stock-reset-details">
                <summary>Stock records that will be zeroed ({resetPreview.plan.changes.length})</summary>
                <ul>{resetPreview.plan.changes.slice(0, 100).map((change) => (
                  <li key={change.stockId}>
                    {change.shopName} — {change.productName}: {change.quantity} → 0 units
                    {!change.hasProduct && " (orphan stock row; no product catalog record)"}
                  </li>
                ))}</ul>
                {resetPreview.plan.changes.length > 100 && <small>Showing 100 of {resetPreview.plan.changes.length} records; the confirmation summary includes the total.</small>}
              </details>
            )}
            {resetPreview.plan.aggregateChanges.length > 0 && (
              <details className="stock-reset-details">
                <summary>Product aggregate changes after reset ({resetPreview.plan.aggregateChanges.length})</summary>
                <ul>{resetPreview.plan.aggregateChanges.slice(0, 100).map((item) => (
                  <li key={item.productId}>
                    {item.productName}: aggregate {item.currentAggregate ?? "missing"} → {item.computedAfterReset}
                  </li>
                ))}</ul>
                {resetPreview.plan.aggregateChanges.length > 100 && <small>Showing 100 of {resetPreview.plan.aggregateChanges.length} aggregate corrections.</small>}
              </details>
            )}
            <button
              type="button"
              className="stock-tool-button stock-tool-danger"
              onClick={startResetReview}
              disabled={resetRunning || (resetPreview.plan.changes.length === 0 && resetPreview.plan.aggregateChanges.length === 0)}
            >
              Review strict zero-stock warning
            </button>
          </div>
        )}
        {resetProgress && resetRunning && (
          <div className="stock-tool-progress" role="status" aria-live="polite">
            <strong>Reset {resetProgress.processed} / {resetProgress.total} stock records</strong>
            <progress max={Math.max(resetProgress.total, 1)} value={resetProgress.processed} />
          </div>
        )}
        {resetResult && (
          <div className={`stock-tool-result ${resetResult.failedChange || resetResult.reconciliation.remainingMismatches ? "stock-tool-warning" : ""}`} role="status">
            <h3>Zero-stock reset result</h3>
            <ul>
              <li>Stock records set to zero: {resetResult.resetRecords}</li>
              <li>Units removed: {resetResult.resetUnits.toLocaleString()}</li>
              <li>Product aggregate documents reconciled: {resetResult.reconciliation.writes} in {resetResult.reconciliation.batchCount} batches of at most 400 writes.</li>
              <li>Remaining aggregate mismatches: {resetResult.reconciliation.remainingMismatches}</li>
              <li>Orphan stock rows retained for review: {resetResult.reconciliation.orphanRows}</li>
            </ul>
          </div>
        )}
      </section>
      {confirmation && (
        <StockConfirmDialog
          summary={confirmation}
          onCancel={() => setConfirmation(null)}
          onRetry={() => {
            setConfirmation(null);
            loadPreview();
          }}
          onConfirm={runInitialization}
        />
      )}
      {resetConfirmation && (
        <StockConfirmDialog
          summary={resetConfirmation}
          onCancel={() => setResetConfirmation(null)}
          onRetry={() => {
            setResetConfirmation(null);
            loadResetPreview();
          }}
          onConfirm={runStockReset}
        />
      )}
    </section>
  );
}

export default InitializeShopStock;
