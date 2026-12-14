import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "../../firebase/firebaseConfig.js";
import {
  loadShopClosures,
  loadShopDeletionData,
  runShopClosure,
} from "../data/shopClosure.js";
import { isShopClosureResumable, createShopDeletionPlan } from "../utils/shopDeletion.js";
import { buildStockChangeSummary } from "../utils/stockConfirmation.js";
import RequestState from "./RequestState.js";
import StockConfirmDialog from "./StockConfirmDialog.jsx";
import "../styles/shopDeletion.css";

const actorName = (actor) => (
  actor?.firebaseUser?.displayName
  || actor?.profile?.name
  || actor?.profile?.email
  || auth.currentUser?.email
  || "Super admin"
);

function ShopDeletionManager({ shop, shops, assignedAdmins, actor, onShopDeleted }) {
  const [closures, setClosures] = useState([]);
  const [closureLoading, setClosureLoading] = useState(true);
  const [closureError, setClosureError] = useState(null);
  const [stockRows, setStockRows] = useState([]);
  const [products, setProducts] = useState([]);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState(null);
  const [option, setOption] = useState("transfer");
  const [destinationShopId, setDestinationShopId] = useState("");
  const [typedShopName, setTypedShopName] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [pendingPlan, setPendingPlan] = useState(null);
  const [pendingShop, setPendingShop] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [completedSummary, setCompletedSummary] = useState(null);

  const activeDestinations = useMemo(() => shops.filter((candidate) => (
    candidate.active === true && candidate.id !== shop?.id
  )), [shop?.id, shops]);
  const selectedDestination = activeDestinations.find((candidate) => candidate.id === destinationShopId) || null;
  const currentClosure = closures.find((closure) => (
    closure.sourceShopId === shop?.id && isShopClosureResumable(closure)
  )) || null;

  const refreshClosures = useCallback(async () => {
    setClosureLoading(true);
    setClosureError(null);
    try {
      setClosures(await loadShopClosures());
    } catch (error) {
      setClosureError(error);
    } finally {
      setClosureLoading(false);
    }
  }, []);

  const refreshStockData = useCallback(async (shopId = shop?.id, destinationId = destinationShopId) => {
    if (!shopId) return;
    setStatsLoading(true);
    setStatsError(null);
    try {
      const data = await loadShopDeletionData(shopId, destinationId);
      setStockRows(data.stockRows);
      setProducts(data.products);
    } catch (error) {
      setStatsError(error);
    } finally {
      setStatsLoading(false);
    }
  }, [destinationShopId, shop?.id]);

  useEffect(() => {
    refreshClosures();
  }, [refreshClosures]);

  useEffect(() => {
    if (!shop?.id) return;
    setTypedShopName("");
    setActionError(null);
    refreshStockData();
  }, [refreshStockData, shop?.id]);

  useEffect(() => {
    if (!shop?.id) return;
    const mainShop = activeDestinations.find((candidate) => candidate.isMain === true);
    setDestinationShopId((current) => (
      current && current !== shop.id && activeDestinations.some((candidate) => candidate.id === current)
        ? current
        : mainShop?.id || activeDestinations[0]?.id || ""
    ));
  }, [activeDestinations, shop?.id]);

  const buildPlan = (targetShop, targetOption, targetDestination) => createShopDeletionPlan({
    shop: targetShop,
    option: targetOption,
    destinationShop: targetOption === "transfer" ? targetDestination : null,
    stockRows,
    products,
  });

  const showConfirmation = (targetShop, targetPlan) => {
    const changes = targetPlan.products.flatMap((item) => {
      const source = {
        productId: item.productId,
        productName: item.productName,
        productImage: item.productImage,
        shopName: item.sourceShopName,
        before: item.sourceBefore,
        after: item.sourceAfter,
      };
      if (targetPlan.option !== "transfer") return [source];
      return [
        source,
        {
          ...source,
          shopName: item.destinationShopName,
          before: item.destinationBefore,
          after: item.destinationAfter,
        },
      ];
    });
    setPendingPlan(targetPlan);
    setPendingShop(targetShop);
    setConfirmation(buildStockChangeSummary({
      type: "shop_deletion",
      title: targetPlan.option === "remove"
        ? `Delete ${targetShop.name} and permanently remove its stock`
        : `Delete ${targetShop.name} and transfer stock to ${targetPlan.destinationShopName}`,
      changes,
      note: targetPlan.option === "remove"
        ? `Shop ${targetShop.name} deleted. Option A is irreversible; the shop stock and corresponding public product totals will be reduced.`
        : `Shop ${targetShop.name} deleted. All stock will be transferred to ${targetPlan.destinationShopName}; public product totals remain unchanged.`,
      actorName: actorName(actor),
    }));
  };

  const beginDeletion = () => {
    setActionError(null);
    try {
      if (shop?.isMain === true) {
        throw new Error("The main shop cannot be deleted. Mark another shop as main first.");
      }
      if (typedShopName !== shop?.name) {
        throw new Error("Type the shop name exactly to confirm deletion.");
      }
      const plan = buildPlan(shop, option, selectedDestination);
      showConfirmation(shop, plan);
    } catch (error) {
      setActionError(error);
    }
  };

  const confirmDeletion = async () => {
    if (!pendingPlan || !pendingShop) throw new Error("Review the shop deletion plan before continuing.");
    setRunning(true);
    setProgress(null);
    setActionError(null);
    try {
      const result = await runShopClosure({
        shop: pendingShop,
        plan: pendingPlan,
        destinationShop: pendingPlan.option === "transfer"
          ? shops.find((candidate) => candidate.id === pendingPlan.destinationShopId)
          : null,
        actorName: actorName(actor),
        onProgress: setProgress,
      });
      setCompletedSummary(result);
      await refreshClosures();
      return `Deleted ${pendingPlan.shopName}. Processed ${result.productsHandled ?? pendingPlan.totalProducts} products and ${result.totalUnitsHandled ?? pendingPlan.totalUnits} units. Product-total mismatches: ${result.productTotalMismatches || 0}.`;
    } finally {
      setRunning(false);
    }
  };

  const makeResumePlan = async (closure) => {
    const targetShop = shops.find((candidate) => candidate.id === closure.sourceShopId) || {
      id: closure.sourceShopId,
      name: closure.sourceShopName,
      active: false,
      isMain: false,
    };
    const destination = closure.option === "transfer"
      ? shops.find((candidate) => candidate.id === closure.destinationShopId)
      : null;
    if (closure.option === "transfer" && (!destination || destination.active !== true)) {
      throw new Error("The planned destination shop is no longer active. Reactivate it before resuming this deletion.");
    }
    if (closure.option === "transfer" && destination.name !== closure.destinationShopName) {
      throw new Error("The planned destination shop name changed. Restore its original name before resuming this deletion.");
    }
    const data = await loadShopDeletionData(
      closure.sourceShopId,
      closure.option === "transfer" ? closure.destinationShopId : "",
    );
    setStockRows(data.stockRows);
    setProducts(data.products);
    return {
      targetShop,
      destination,
      plan: createShopDeletionPlan({
        shop: targetShop,
        option: closure.option,
        destinationShop: destination,
        stockRows: data.stockRows,
        products: data.products,
      }),
    };
  };

  const resumeClosure = async (closure) => {
    setActionError(null);
    setProgress(null);
    try {
      const { targetShop, destination, plan } = await makeResumePlan(closure);
      if (closure.phase === "preparing") {
        showConfirmation(targetShop, plan);
        return;
      }
      setRunning(true);
      const result = await runShopClosure({
        shop: targetShop,
        plan,
        destinationShop: destination,
        actorName: actorName(actor),
        onProgress: setProgress,
      });
      await refreshClosures();
      setActionError(null);
      if (result.phase === "complete") onShopDeleted?.();
    } catch (error) {
      setActionError(error);
      await refreshClosures();
    } finally {
      setRunning(false);
    }
  };

  const closeConfirmation = () => {
    const completed = Boolean(completedSummary);
    setConfirmation(null);
    setPendingPlan(null);
    setPendingShop(null);
    setCompletedSummary(null);
    if (completed) onShopDeleted?.();
  };

  const positiveRows = stockRows.filter((row) => row.shopId === shop?.id && row.quantity > 0);
  const totalUnits = positiveRows.reduce((sum, row) => sum + row.quantity, 0);
  const unfinishedClosures = closures.filter(isShopClosureResumable);

  return (
    <section className="shop-deletion-panel">
      <header>
        <div>
          <h2>Delete shop</h2>
          <p>Historical orders, stock movements, stock transfers, and POS customers will remain unchanged.</p>
        </div>
      </header>

      {shop?.isMain === true && (
        <p className="shop-deletion-notice" role="status">
          The main shop cannot be deleted. Mark another shop as main first.
        </p>
      )}
      {currentClosure && (
        <p className="shop-deletion-notice" role="status">
          This shop is locked while its deletion plan is {currentClosure.phase}.
        </p>
      )}

      {shop && shop.isMain !== true && !currentClosure && (
        <div className="shop-deletion-summary">
          <p><strong>{assignedAdmins.length}</strong> assigned admin{assignedAdmins.length === 1 ? "" : "s"} will become customers and lose their shop assignment.</p>
          <ul>
            {assignedAdmins.map((admin) => (
              <li key={admin.uid}>{admin.firstName || admin.displayName || admin.email || admin.uid}</li>
            ))}
            {assignedAdmins.length === 0 && <li>No admins assigned.</li>}
          </ul>
          <p>What stays: historical orders, stock movements, transfers, and POS customers.</p>

          <RequestState
            loading={statsLoading}
            error={statsError}
            resource="shop stock and product details"
            loadingMessage="Loading stock summary..."
            onRetry={() => refreshStockData()}
          >
            <p>
              Stock to handle: <strong>{positiveRows.length} products · {totalUnits.toLocaleString()} units</strong>
            </p>
          </RequestState>

          <div className="shop-deletion-options">
            <label>
              <input
                type="radio"
                name="shop-deletion-option"
                value="transfer"
                checked={option === "transfer"}
                onChange={() => setOption("transfer")}
                disabled={Boolean(currentClosure) || statsLoading}
              />
              <span>Transfer all stock to another shop (recommended)</span>
            </label>
            {option === "transfer" && (
              <label className="shop-deletion-destination">
                <span>Destination shop</span>
                <select
                  value={destinationShopId}
                  onChange={(event) => {
                    setDestinationShopId(event.target.value);
                    refreshStockData(shop.id, event.target.value);
                  }}
                  disabled={Boolean(currentClosure) || statsLoading}
                >
                  {activeDestinations.map((destination) => (
                    <option key={destination.id} value={destination.id}>
                      {destination.name}{destination.isMain ? " · Main" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <input
                type="radio"
                name="shop-deletion-option"
                value="remove"
                checked={option === "remove"}
                onChange={() => setOption("remove")}
                disabled={Boolean(currentClosure) || statsLoading}
              />
              <span>
                Delete the shop and its stock permanently
                <strong> This option is irreversible.</strong>
              </span>
            </label>
          </div>

          <label className="shop-deletion-name">
            <span>Type <strong>{shop.name}</strong> to confirm</span>
            <input
              value={typedShopName}
              onChange={(event) => setTypedShopName(event.target.value)}
              disabled={Boolean(currentClosure) || statsLoading}
            />
          </label>
          {actionError && <RequestState error={actionError} resource="shop deletion" />}
          <button
            type="button"
            className="shops-danger-button shop-deletion-submit"
            onClick={beginDeletion}
            disabled={
              Boolean(currentClosure)
              || statsLoading
              || Boolean(statsError)
              || typedShopName !== shop.name
              || (option === "transfer" && !selectedDestination)
            }
          >
            Review deletion
          </button>
        </div>
      )}

      <div className="shop-closure-resume">
        <h3>Interrupted deletions</h3>
        {closureError ? (
          <RequestState error={closureError} resource="shop deletion plans" onRetry={refreshClosures} />
        ) : closureLoading ? (
          <RequestState loading loadingMessage="Loading deletion plans..." />
        ) : unfinishedClosures.length === 0 ? (
          <p>No interrupted shop deletions.</p>
        ) : (
          <ul>
            {unfinishedClosures.map((closure) => (
              <li key={closure.id}>
                <span>
                  <strong>{closure.sourceShopName}</strong>
                  <small>
                    {closure.phase} · {closure.completedProducts || 0}/{closure.totalProducts || 0} products
                    {closure.option === "transfer" ? ` · destination ${closure.destinationShopName}` : ""}
                  </small>
                </span>
                <button type="button" onClick={() => resumeClosure(closure)} disabled={running}>
                  {running ? "Working..." : closure.phase === "preparing" ? "Review and resume" : "Resume"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {progress && (
        <div className="shop-deletion-progress" role="status" aria-live="polite">
          <strong>{progress.label}</strong>
          <progress max={Math.max(progress.total, 1)} value={progress.processed} />
        </div>
      )}
      {actionError && shop?.status === "closing" && (
        <RequestState error={actionError} resource="shop deletion" />
      )}

      {confirmation && (
        <StockConfirmDialog
          summary={confirmation}
          onCancel={closeConfirmation}
          onRetry={() => {
            setConfirmation(null);
            setPendingPlan(null);
            setPendingShop(null);
            setCompletedSummary(null);
            refreshClosures();
            refreshStockData(
              pendingShop?.id || shop?.id,
              pendingPlan?.option === "transfer" ? pendingPlan.destinationShopId : "",
            );
          }}
          onConfirm={confirmDeletion}
        />
      )}
    </section>
  );
}

export default ShopDeletionManager;
