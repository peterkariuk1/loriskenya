import { useEffect, useState } from "react";
import { isSuperAdmin, productPermissions } from "../utils/adminAccess.js";

const STORAGE_KEY = "admin-products-print-options-v1";

const createDefaults = ({ canPrintStock, superAdmin, shopId }) => ({
  groupByGender: false,
  groupByCategory: false,
  startGroupsOnNewPage: false,
  includePrice: true,
  includeStock: canPrintStock,
  includeShop: canPrintStock,
  hideZeroStock: false,
  shopId: superAdmin ? "all" : shopId,
});

const readOptions = (defaults) => {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    return stored ? { ...defaults, ...JSON.parse(stored) } : defaults;
  } catch {
    return defaults;
  }
};

const saveOptions = (options) => {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    return;
  }
};

const Checkbox = ({ checked, onChange, disabled = false, children }) => (
  <label className={`product-print-checkbox${disabled ? " disabled" : ""}`}>
    <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} />
    <span>{children}</span>
  </label>
);

function ProductPrintDialog({
  actor,
  shops = [],
  shopsLoading = false,
  shopsError = "",
  loading = false,
  previewLoading = false,
  previewError = "",
  error = "",
  summary = "",
  stockNotice = "",
  emptyMessage = "",
  onClose,
  onPreview,
  onPrepare,
}) {
  const profile = actor?.profile;
  const superAdmin = isSuperAdmin(profile);
  const canPrintStock = superAdmin || productPermissions(profile, actor?.shop).editStock;
  const defaults = createDefaults({
    canPrintStock,
    superAdmin,
    shopId: actor?.shop?.id || "",
  });
  const [options, setOptions] = useState(() => {
    const saved = readOptions(defaults);
    const next = { ...defaults, ...saved };
    if (!canPrintStock) {
      next.includeStock = false;
      next.includeShop = false;
      next.hideZeroStock = false;
    } else if (!superAdmin) {
      next.shopId = actor?.shop?.id || "";
      if (next.includeStock) next.includeShop = true;
    } else if (!shopsLoading && shops.length && next.shopId !== "all"
      && !shops.some((shop) => shop.id === next.shopId)) {
      next.shopId = "all";
    }
    if (superAdmin && next.shopId === "all" && next.includeStock) next.includeShop = true;
    return next;
  });

  const updateOptions = (patch) => {
    setOptions((current) => {
      const next = { ...current, ...patch };
      if (!canPrintStock) {
        next.includeStock = false;
        next.includeShop = false;
      } else if (!superAdmin && next.includeStock) {
        next.shopId = actor?.shop?.id || "";
        next.includeShop = true;
      } else if (next.shopId === "all" && next.includeStock) {
        next.includeShop = true;
      }
      saveOptions(next);
      return next;
    });
  };

  const selectedShopExists = shops.some((shop) => shop.id === options.shopId);
  const selectedShopId = superAdmin && options.shopId !== "all" && !selectedShopExists
    ? "all"
    : options.shopId;
  const allShopsNeedsLocation = superAdmin && selectedShopId === "all" && options.includeStock;
  const locationDisabled = !canPrintStock || allShopsNeedsLocation;
  const canConfirm = !loading && !previewLoading && !shopsLoading && !shopsError
    && Boolean(summary) && !emptyMessage && !previewError;
  const canSwitchToCatalogue = Boolean(
    stockNotice || (options.includeStock && emptyMessage.includes("all hidden by: Hide zero stock"))
  );
  const showStockNotice = stockNotice && !emptyMessage.includes(stockNotice);

  useEffect(() => {
    if (shopsLoading || shopsError) return;
    onPreview?.({ ...options, shopId: selectedShopId });
  }, [options, selectedShopId, shopsLoading, shopsError, onPreview]);

  return (
    <div className="update-modal-backdrop product-print-backdrop" onClick={loading ? undefined : onClose}>
      <section
        className="product-print-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-print-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="product-print-header">
          <div>
            <p className="product-print-eyebrow">Products</p>
            <h2 id="product-print-title">Print options</h2>
          </div>
          <button type="button" className="update-modal-close" onClick={onClose} disabled={loading} aria-label="Close print options">×</button>
        </header>

        <div className="product-print-body">
          {superAdmin ? (
            <label className="product-print-field">
              <span>Shop scope</span>
              <select
                value={selectedShopId}
                onChange={(event) => updateOptions({ shopId: event.target.value })}
                disabled={shopsLoading || Boolean(shopsError)}
              >
                <option value="all">All shops</option>
                {[...shops]
                  .sort((left, right) => String(left.name || "").localeCompare(String(right.name || "")))
                  .map((shop) => (
                    <option key={shop.id} value={shop.id}>
                      {shop.name || "Unnamed shop"}{shop.active === false ? " (inactive)" : ""}
                    </option>
                  ))}
              </select>
            </label>
          ) : canPrintStock ? (
            <p className="product-print-fixed-shop">
              Stock location: <strong>{actor?.shop?.name || "Assigned shop"}</strong> (fixed)
            </p>
          ) : null}

          <fieldset className="product-print-fieldset">
            <legend>Group by</legend>
            <Checkbox
              checked={options.groupByGender}
              onChange={(event) => updateOptions({ groupByGender: event.target.checked })}
            >
              Gender
            </Checkbox>
            <Checkbox
              checked={options.groupByCategory}
              onChange={(event) => updateOptions({ groupByCategory: event.target.checked })}
            >
              Product type
            </Checkbox>
            <Checkbox
              checked={options.startGroupsOnNewPage}
              onChange={(event) => updateOptions({ startGroupsOnNewPage: event.target.checked })}
              disabled={!options.groupByGender && !options.groupByCategory}
            >
              Start each top-level group on a new page
            </Checkbox>
          </fieldset>

          <fieldset className="product-print-fieldset">
            <legend>Columns</legend>
            <p className="product-print-always-column">Product name is always included.</p>
            <Checkbox
              checked={options.includePrice}
              onChange={(event) => updateOptions({ includePrice: event.target.checked })}
            >
              Price (KSh)
            </Checkbox>
            {canPrintStock && (
              <>
                <Checkbox
                  checked={options.includeStock}
                  onChange={(event) => updateOptions({ includeStock: event.target.checked })}
                >
                  Stock quantity
                </Checkbox>
                <Checkbox
                  checked={options.includeShop}
                  onChange={(event) => updateOptions({ includeShop: event.target.checked })}
                  disabled={locationDisabled || (!superAdmin && options.includeStock)}
                >
                  Shop location{!superAdmin ? ` · ${actor?.shop?.name || "Assigned shop"}` : ""}
                </Checkbox>
                <Checkbox
                  checked={options.hideZeroStock}
                  onChange={(event) => updateOptions({ hideZeroStock: event.target.checked })}
                  disabled={!options.includeStock}
                >
                  Hide products with zero stock
                </Checkbox>
                {allShopsNeedsLocation && (
                  <p className="product-print-hint">Shop location is required to identify each shop's stock row.</p>
                )}
              </>
            )}
          </fieldset>

          {shopsLoading && <p className="product-print-status" role="status">Loading shop list…</p>}
          {shopsError && <p className="product-print-error" role="alert">{shopsError}</p>}
          {previewLoading && <p className="product-print-status" role="status">Calculating products for these options…</p>}
          {previewError && <p className="product-print-error" role="alert">{previewError}</p>}
          {showStockNotice && <p className="product-print-status" role="status">{stockNotice}</p>}
          {emptyMessage && <p className="product-print-error" role="alert">{emptyMessage}</p>}
          {error && <p className="product-print-error" role="alert">{error}</p>}
          {summary && <p className="product-print-status" role="status">{summary}</p>}
          {loading && <p className="product-print-status" role="status">Refreshing products and stock…</p>}
          {canSwitchToCatalogue && canPrintStock && (
            <button
              type="button"
              className="update-cancel-btn product-print-catalogue-action"
              onClick={() => updateOptions({
                includeStock: false,
                includeShop: false,
                hideZeroStock: false,
              })}
              disabled={previewLoading || loading}
            >
              Print catalogue without stock columns
            </button>
          )}
        </div>

        <footer className="product-print-actions">
          <button type="button" className="update-cancel-btn" onClick={onClose} disabled={loading}>Cancel</button>
          <button type="button" className="update-action-btn update-save-btn" onClick={() => onPrepare({ ...options, shopId: selectedShopId })} disabled={!canConfirm}>
            {loading ? "Preparing…" : summary ? "Print again" : "Prepare & Print"}
          </button>
        </footer>
      </section>
    </div>
  );
}

export default ProductPrintDialog;
