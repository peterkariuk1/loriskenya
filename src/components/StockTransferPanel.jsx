import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { auth, db } from "../../firebase/firebaseConfig.js";
import { applyTransferInTransaction, invalidateProductsAfterStockChange } from "../data/stockService.js";
import { canTransferStock, isSuperAdmin } from "../utils/adminAccess.js";
import { getStockTransferValidationError } from "../utils/stockTransfer.js";
import { buildStockChangeSummary } from "../utils/stockConfirmation.js";
import StockConfirmDialog from "./StockConfirmDialog.jsx";

const isValidQuantity = (value) => (
  typeof value === "number"
  && Number.isSafeInteger(value)
  && value >= 0
);

function StockTransferPanel({ product, actor, onTransferComplete }) {
  const superAdmin = isSuperAdmin(actor?.profile);
  const canTransfer = canTransferStock(actor?.profile);
  const [shops, setShops] = useState([]);
  const [directory, setDirectory] = useState([]);
  const [sourceShopId, setSourceShopId] = useState("");
  const [destinationShopId, setDestinationShopId] = useState("");
  const [shopsLoading, setShopsLoading] = useState(false);
  const [stockLoading, setStockLoading] = useState(false);
  const [sourceQuantity, setSourceQuantity] = useState(null);
  const [destinationQuantity, setDestinationQuantity] = useState(null);
  const [sourceHasDocument, setSourceHasDocument] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [review, setReview] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [stockRefresh, setStockRefresh] = useState(0);
  const transferOperationRef = useRef(null);

  const sourceOptions = useMemo(
    () => shops.filter((shop) => shop.active === true),
    [shops],
  );
  const sourceShop = sourceOptions.find((shop) => shop.id === sourceShopId) || null;
  const destinationShop = directory.find((shop) => shop.id === destinationShopId) || null;
  const destinationOptions = directory.filter((shop) => (
    shop.active === true && shop.id !== sourceShopId
  ));
  const amount = Number(quantity);

  const loadShops = useCallback(async () => {
    if (!canTransfer) return;
    setShopsLoading(true);
    setError("");
    try {
      const directoryPromise = getDocs(query(
        collection(db, "shop_directory"),
        where("active", "==", true),
        orderBy("name"),
      ));
      const shopsPromise = superAdmin
        ? getDocs(query(collection(db, "shops"), orderBy("name")))
        : Promise.resolve(null);
      const [directorySnapshot, shopsSnapshot] = await Promise.all([directoryPromise, shopsPromise]);
      const nextDirectory = directorySnapshot.docs.map((shopDoc) => ({
        id: shopDoc.id,
        ...shopDoc.data(),
      })).filter((shop) => shop.active === true);
      const nextShops = (shopsSnapshot?.docs || []).map((shopDoc) => ({
        id: shopDoc.id,
        ...shopDoc.data(),
      }));
      const nextSourceOptions = nextShops.filter((shop) => shop.active === true);
      const preferredSource = nextSourceOptions.find((shop) => shop.isMain === true)
        || nextSourceOptions[0];
      const preferredDestination = nextDirectory.find((shop) => shop.id !== preferredSource?.id);

      setDirectory(nextDirectory);
      setShops(nextShops);
      setSourceShopId(preferredSource?.id || "");
      setDestinationShopId(preferredDestination?.id || "");
    } catch (loadError) {
      setError(`Could not load active shops (${loadError.code || "unknown error"}).`);
    } finally {
      setShopsLoading(false);
    }
  }, [canTransfer, superAdmin]);

  useEffect(() => {
    loadShops();
  }, [loadShops]);

  useEffect(() => {
    let active = true;
    setSourceQuantity(null);
    setDestinationQuantity(null);
    setSourceHasDocument(false);
    setReview(null);
    if (
      !canTransfer
      || !sourceShopId
      || !destinationShopId
      || sourceShopId === destinationShopId
      || !product?.id
    ) {
      setStockLoading(false);
      return () => { active = false; };
    }

    const sourceRef = doc(db, "shop_stock", `${sourceShopId}__${product.id}`);
    const destinationRef = doc(db, "shop_stock", `${destinationShopId}__${product.id}`);
    setStockLoading(true);
    setError("");
    Promise.all([getDoc(sourceRef), getDoc(destinationRef)])
      .then(([sourceSnapshot, destinationSnapshot]) => {
        if (!active) return;
        const fromQuantity = sourceSnapshot.exists() ? sourceSnapshot.data().quantity : 0;
        const toQuantity = destinationSnapshot.exists() ? destinationSnapshot.data().quantity : 0;
        setSourceHasDocument(sourceSnapshot.exists());
        setSourceQuantity(fromQuantity);
        setDestinationQuantity(toQuantity);
      })
      .catch((loadError) => {
        if (active) setError(`Could not read the selected shops' stock (${loadError.code || "unknown error"}).`);
      })
      .finally(() => {
        if (active) setStockLoading(false);
      });

    return () => { active = false; };
  }, [canTransfer, destinationShopId, product?.id, sourceShopId, stockRefresh]);

  const validateTransfer = () => {
    if (!sourceShop || !destinationShop) return "Choose an active source and destination shop.";
    return getStockTransferValidationError({
      sourceShopId: sourceShop.id,
      destinationShopId: destinationShop.id,
      sourceQuantity,
      destinationQuantity,
      quantity: amount,
      note,
    });
  };

  const handleReview = (event) => {
    event.preventDefault();
    const validationError = validateTransfer();
    if (validationError) {
      setError(validationError);
      setReview(null);
      return;
    }
    setError("");
    const nextReview = {
      quantity: amount,
      fromBefore: sourceQuantity,
      fromAfter: sourceQuantity - amount,
      toBefore: destinationQuantity,
      toAfter: destinationQuantity + amount,
    };
    transferOperationRef.current = {
      transferRef: doc(collection(db, "stock_transfers")),
      sourceMovementRef: doc(collection(db, "stock_movements")),
      destinationMovementRef: doc(collection(db, "stock_movements")),
    };
    setReview(nextReview);
    setConfirmation(buildStockChangeSummary({
      type: "transfer",
      product,
      sourceShop,
      destinationShop,
      quantity: nextReview.quantity,
      before: nextReview.fromBefore,
      after: nextReview.toBefore,
      note,
      actorName: actor?.firebaseUser?.displayName
        || actor?.profile?.name
        || actor?.profile?.email
        || auth.currentUser?.email
        || "Admin",
    }));
  };

  const handleConfirm = async () => {
    if (!review || saving) return;
    const uid = auth.currentUser?.uid;
    if (!uid) {
      setError("Your sign-in session could not be verified. Sign in again before transferring stock.");
      return;
    }
    const productTotal = product?.stockQuantity;
    if (!isValidQuantity(productTotal)) {
      setError("The product's global stock total is invalid. Correct it before transferring stock.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");
    try {
      const { transferRef, sourceMovementRef, destinationMovementRef } = transferOperationRef.current || {};
      if (!transferRef || !sourceMovementRef || !destinationMovementRef) {
        throw new Error("The stock confirmation has expired. Review the transfer again.");
      }
      const sourceRef = doc(db, "shop_stock", `${sourceShop.id}__${product.id}`);
      const destinationRef = doc(db, "shop_stock", `${destinationShop.id}__${product.id}`);
      const actorName = actor?.firebaseUser?.displayName
        || actor?.profile?.name
        || actor?.profile?.email
        || actor?.firebaseUser?.email
        || uid;
      const movementNote = note.trim() || `Transfer to ${destinationShop.name}`;

      const result = await runTransaction(db, async (transaction) => {
        const [sourceSnapshot, destinationSnapshot] = await Promise.all([
          transaction.get(sourceRef),
          transaction.get(destinationRef),
        ]);
        if (!sourceSnapshot.exists()) {
          throw new Error("The source stock record no longer exists.");
        }

        const fromBefore = sourceSnapshot.data().quantity;
        const toBefore = destinationSnapshot.exists() ? destinationSnapshot.data().quantity : 0;
        if (!isValidQuantity(fromBefore) || !isValidQuantity(toBefore)) {
          throw new Error("A shop stock record has an invalid quantity.");
        }
        if (fromBefore !== review.fromBefore || toBefore !== review.toBefore) {
          throw new Error("Shop stock changed after review. Reload the quantities and review the transfer again.");
        }
        if (review.quantity > fromBefore) {
          throw new Error("Source stock changed. Reload the product and enter a new quantity.");
        }

        const timestamp = serverTimestamp();
        const transferPlan = applyTransferInTransaction(transaction, {
          sourceRef,
          destinationRef,
          sourceSnapshot,
          destinationSnapshot,
          sourceShopId: sourceShop.id,
          destinationShopId: destinationShop.id,
          productId: product.id,
          quantity: review.quantity,
          operationId: transferRef.id,
          uid,
          timestamp,
        });
        const fromAfter = transferPlan.sourceAfter;
        const toAfter = transferPlan.destinationAfter;
        transaction.set(transferRef, {
          productId: product.id,
          productName: product.name || "",
          fromShopId: sourceShop.id,
          fromShopName: sourceShop.name || "",
          toShopId: destinationShop.id,
          toShopName: destinationShop.name || "",
          quantity: review.quantity,
          note: note.trim(),
          createdBy: uid,
          createdByName: actorName,
          createdAt: timestamp,
          fromBefore,
          fromAfter,
          toBefore,
          toAfter,
          fromMovementId: sourceMovementRef.id,
          toMovementId: destinationMovementRef.id,
        });
        transaction.set(sourceMovementRef, {
          shopId: sourceShop.id,
          productId: product.id,
          productName: product.name || "",
          change: -review.quantity,
          previousQty: fromBefore,
          newQty: fromAfter,
          productTotalBefore: productTotal,
          productTotalAfter: productTotal,
          type: "transfer_out",
          note: movementNote,
          createdBy: uid,
          createdAt: timestamp,
          operationId: transferRef.id,
        });
        transaction.set(destinationMovementRef, {
          shopId: destinationShop.id,
          productId: product.id,
          productName: product.name || "",
          change: review.quantity,
          previousQty: toBefore,
          newQty: toAfter,
          productTotalBefore: productTotal,
          productTotalAfter: productTotal,
          type: "transfer_in",
          note: movementNote,
          createdBy: uid,
          createdAt: timestamp,
          operationId: transferRef.id,
        });
        return { fromAfter, toAfter };
      });

      invalidateProductsAfterStockChange();

      onTransferComplete?.({
        productId: product.id,
        sourceShopId: sourceShop.id,
        destinationShopId: destinationShop.id,
        sourceQuantity: result.fromAfter,
        destinationQuantity: result.toAfter,
      });

      setSourceQuantity(result.fromAfter);
      setDestinationQuantity(result.toAfter);
      setSourceHasDocument(true);
      setQuantity("");
      setNote("");
      setReview(null);
      setMessage(`Transferred ${review.quantity} units from ${sourceShop.name} to ${destinationShop.name}.`);
      return `Transferred ${review.quantity} units from ${sourceShop.name} to ${destinationShop.name}.`;
    } finally {
      setSaving(false);
    }
  };

  if (!canTransfer) return null;

  const noSourceStock = Boolean(sourceShopId && destinationShopId && sourceShopId !== destinationShopId)
    && (sourceQuantity === 0 || (sourceQuantity === null && !stockLoading));
  const disabledReason = stockLoading
    ? "Checking stock…"
    : !sourceHasDocument
      ? "No source stock record exists for this product."
      : sourceQuantity === 0
        ? "This shop has no stock of this product."
        : !destinationShop
          ? "Choose an active destination shop."
          : "";

  return (
    <section className="stock-transfer-panel">
      <div className="stock-transfer-heading">
        <div>
          <h4>Transfer between shops</h4>
          <p>Moves stock between shop records without changing the product's global total.</p>
        </div>
      </div>
      {shopsLoading ? <p>Loading active shops…</p> : (
        <>
          <div className="stock-transfer-fields">
            <label>
              <span>From shop</span>
              {superAdmin ? (
                <select
                  value={sourceShopId}
                  onChange={(event) => {
                    setSourceShopId(event.target.value);
                    setReview(null);
                    setError("");
                    setMessage("");
                  }}
                  disabled={saving}
                >
                  <option value="">Select source shop</option>
                  {sourceOptions.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
                </select>
              ) : <strong>{sourceShop?.name || "Your assigned shop"}</strong>}
            </label>
            <label>
              <span>To shop</span>
              <select
                value={destinationShopId}
                onChange={(event) => {
                  setDestinationShopId(event.target.value);
                  setReview(null);
                  setError("");
                  setMessage("");
                }}
                disabled={saving}
              >
                <option value="">Select destination shop</option>
                {destinationOptions.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
              </select>
            </label>
          </div>

          <div className="stock-transfer-balance" aria-live="polite">
            <span>Source: {stockLoading ? "checking…" : sourceQuantity ?? "—"} units</span>
            <span>Destination: {stockLoading ? "checking…" : destinationQuantity ?? "—"} units</span>
          </div>

          {noSourceStock && (
            <p className="stock-transfer-blocked" role="status">{disabledReason}</p>
          )}
          {error && <p className="stock-transfer-error" role="alert">{error}</p>}
          {message && <p className="stock-transfer-success" role="status">{message}</p>}

          <form onSubmit={handleReview}>
            <div className="stock-transfer-fields">
              <label>
                <span>Quantity to transfer</span>
                <input
                  type="number"
                  min="1"
                  max={isValidQuantity(sourceQuantity) ? sourceQuantity : undefined}
                  step="1"
                  value={quantity}
                  onChange={(event) => {
                    setQuantity(event.target.value);
                    setReview(null);
                  }}
                  disabled={saving || stockLoading || !sourceHasDocument || sourceQuantity <= 0}
                  required
                />
              </label>
              <label>
                <span>Note (optional)</span>
                <input
                  type="text"
                  maxLength="500"
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                    setReview(null);
                  }}
                  disabled={saving}
                />
              </label>
            </div>
            <button
              type="submit"
              className="stock-tool-button"
              disabled={saving || stockLoading || !sourceHasDocument || sourceQuantity <= 0 || !destinationShop}
              title={disabledReason}
            >
              Review transfer
            </button>
          </form>
        </>
      )}
      {confirmation && (
        <StockConfirmDialog
          summary={confirmation}
          onCancel={() => {
            setConfirmation(null);
            setReview(null);
            transferOperationRef.current = null;
          }}
          onRetry={() => {
            setConfirmation(null);
            setReview(null);
            transferOperationRef.current = null;
            setStockRefresh((current) => current + 1);
          }}
          onConfirm={handleConfirm}
        />
      )}
    </section>
  );
}

export default StockTransferPanel;
