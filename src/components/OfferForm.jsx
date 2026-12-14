import { useMemo, useState } from "react";
import { serverTimestamp, Timestamp } from "firebase/firestore";
import { saveOffer } from "../data/offerAdmin.js";
import {
  BANNER_ALIGNMENTS,
  BANNER_EFFECTS,
  buildOfferDoc,
  DEFAULT_BANNER_STYLE,
  DEFAULT_PARAMS,
  describeOffer,
  EXPIRY_PRESETS,
  formatKes,
  FREE_FROM_OPTIONS,
  OFFER_NAME_MAX,
  OFFER_TYPES,
  normalizeBannerStyle,
  previewOffer,
  PRICE_CUT_MODES,
  toDate,
  validateOffer,
} from "../offers/offerModel.js";
import { normalizeValue } from "../utils/storefrontCategories.js";
import { isProductAvailable } from "../utils/inventory.js";
import { OfferBannerView } from "./OfferBanner.jsx";

// <input type="datetime-local"> works in local time without seconds.
const toLocalInput = (date) => {
  if (!date) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};
const fromLocalInput = (value) => (value ? new Date(value) : null);

const PRODUCT_RESULTS_LIMIT = 50;

const toForm = (offer) => {
  const type = offer?.type || "price_cut";
  const params = Object.fromEntries(Object.entries(offer?.params || {}).map(([key, value]) => [key, String(value)]));
  return {
    id: offer?.id,
    name: offer?.name || "",
    type,
    targetType: offer?.targetType || "products",
    productIds: offer?.productIds || [],
    categories: offer?.categories || [],
    paramsByType: { ...DEFAULT_PARAMS, [type]: { ...DEFAULT_PARAMS[type], ...params } },
    showInBanner: Boolean(offer?.showInBanner),
    bannerStyle: normalizeBannerStyle(offer?.bannerStyle),
    paused: Boolean(offer?.paused),
    startAt: toDate(offer?.startAt) || new Date(),
    endAt: toDate(offer?.endAt),
    expiryPreset: offer?.endAt ? "custom" : "1w",
  };
};

const formToOffer = (form) => ({
  ...form,
  params: form.paramsByType[form.type],
  endAt: form.expiryPreset === "custom"
    ? form.endAt
    : EXPIRY_PRESETS.find((preset) => preset.value === form.expiryPreset).apply(form.startAt),
});

const OfferForm = ({ offer, isDuplicate = false, products, stockAvailabilityKnown = true, otherOffers, onClose, onSaved }) => {
  const [form, setForm] = useState(() => toForm(offer));
  const [productSearch, setProductSearch] = useState("");
  const [sampleId, setSampleId] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const isEdit = Boolean(form.id) && !isDuplicate;

  const draft = useMemo(() => formToOffer(form), [form]);
  const { errors, warnings, eligible } = useMemo(
    () => validateOffer(draft, { products, otherOffers }),
    [draft, products, otherOffers]
  );
  const showErrors = submitted ? errors : {};
  const params = draft.params;

  const categoryOptions = useMemo(() => {
    const options = new Map();
    products.forEach((product) => {
      const key = normalizeValue(product.category);
      if (key && !options.has(key)) options.set(key, String(product.category).trim());
    });
    // Keep saved categories visible even if no product uses them any more.
    form.categories.forEach((category) => {
      if (!options.has(normalizeValue(category))) options.set(normalizeValue(category), category);
    });
    return [...options.values()].sort((a, b) => a.localeCompare(b));
  }, [products, form.categories]);

  const productResults = useMemo(() => {
    const term = productSearch.trim().toLowerCase();
    const matches = term
      ? products.filter((product) => `${product.name} ${product.category}`.toLowerCase().includes(term))
      : products;
    return matches.slice(0, PRODUCT_RESULTS_LIMIT);
  }, [products, productSearch]);

  const selectedProducts = form.productIds.map((id) => (
    products.find((product) => product.id === id) || { id, name: "Deleted product" }
  ));

  const sample = eligible.find((product) => product.id === sampleId)
    || eligible.find(isProductAvailable)
    || eligible[0];
  const preview = previewOffer(draft, sample, eligible, stockAvailabilityKnown);

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const setParam = (key, value) => setForm((current) => ({
    ...current,
    paramsByType: { ...current.paramsByType, [current.type]: { ...current.paramsByType[current.type], [key]: value } },
  }));
  const setBannerStyle = (patch) => setForm((current) => ({ ...current, bannerStyle: { ...current.bannerStyle, ...patch } }));
  const toggleIn = (key, value) => setForm((current) => ({
    ...current,
    [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value],
  }));

  const handleClose = () => { if (!saving) onClose(); };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    // Re-check against the current time in case the form sat open past the end date.
    if (Object.keys(validateOffer(draft, { products, otherOffers }).errors).length) return;
    setSaving(true);
    setSaveError("");
    try {
      const data = buildOfferDoc(draft);
      const firestoreData = {
        ...data,
        startAt: Timestamp.fromDate(data.startAt || new Date()),
        endAt: Timestamp.fromDate(data.endAt),
        updatedAt: serverTimestamp(),
      };
      // Turning the banner on here switches it off on every other offer (one transaction).
      const bannerSelectedAt = data.showInBanner ? { bannerSelectedAt: new Date() } : {};
      if (isEdit) {
        const { clearedIds } = await saveOffer({ id: form.id, data: firestoreData });
        onSaved({ ...offer, ...data, ...bannerSelectedAt, id: form.id }, false, clearedIds);
      } else {
        const { id, clearedIds } = await saveOffer({ data: { ...firestoreData, createdAt: serverTimestamp() } });
        onSaved({ ...data, ...bannerSelectedAt, id, createdAt: new Date() }, true, clearedIds);
      }
    } catch (error) {
      console.error("Error saving offer:", error);
      setSaveError(`Could not save the offer (${error.code || error.message || "unknown error"}). Nothing was changed.`);
      setSaving(false);
    }
  };

  const endValue = draft.endAt;

  return (
    <div className="update-modal-backdrop" onClick={handleClose}>
      <div
        className="product-edit-modal offer-form-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="offer-form-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="update-modal-header">
          <div>
            <h3 id="offer-form-title">{isEdit ? "Edit offer" : "Create offer"}</h3>
            {isEdit && <p>{offer.name}</p>}
          </div>
          <button type="button" className="update-modal-close" onClick={handleClose} aria-label="Close offer form" disabled={saving}>×</button>
        </div>

        <form className="product-edit-form" onSubmit={handleSubmit} noValidate>
          <label className="span-2">Offer name (shown on the banner)
            <input
              value={form.name}
              maxLength={OFFER_NAME_MAX}
              onChange={(event) => set({ name: event.target.value })}
              placeholder="e.g. November Black Sale"
              aria-invalid={Boolean(showErrors.name)}
            />
            <small>{form.name.trim().length}/{OFFER_NAME_MAX} characters</small>
            {showErrors.name && <span className="product-edit-error">{showErrors.name}</span>}
          </label>

          <fieldset className="span-2 offer-fieldset">
            <legend>Type of offer</legend>
            <div className="offer-segmented">
              {OFFER_TYPES.map((type) => (
                <label key={type.value} className={form.type === type.value ? "selected" : ""}>
                  <input type="radio" name="offer-type" value={type.value} checked={form.type === type.value} onChange={() => set({ type: type.value })} />
                  {type.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="span-2 offer-fieldset">
            <legend>Which products?</legend>
            <div className="offer-segmented">
              {[["products", "Pick products"], ["categories", "Whole categories"]].map(([value, label]) => (
                <label key={value} className={form.targetType === value ? "selected" : ""}>
                  <input type="radio" name="offer-target" value={value} checked={form.targetType === value} onChange={() => set({ targetType: value })} />
                  {label}
                </label>
              ))}
            </div>

            {form.targetType === "products" ? (
              <div className="offer-picker">
                {selectedProducts.length > 0 && (
                  <ul className="offer-chips" aria-label="Selected products">
                    {selectedProducts.map((product) => (
                      <li key={product.id}>
                        {product.name}
                        <button type="button" onClick={() => toggleIn("productIds", product.id)} aria-label={`Remove ${product.name}`}>×</button>
                      </li>
                    ))}
                  </ul>
                )}
                <input
                  type="search"
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                  placeholder="Search products by name or category"
                  aria-label="Search products"
                />
                <ul className="offer-option-list">
                  {productResults.map((product) => (
                    <li key={product.id}>
                      <label>
                        <input type="checkbox" checked={form.productIds.includes(product.id)} onChange={() => toggleIn("productIds", product.id)} />
                        <span>{product.name}</span>
                        <small>
                          {product.category || "Uncategorized"} · {formatKes(product.price)}
                          {stockAvailabilityKnown
                            ? (isProductAvailable(product) ? "" : " · out of stock")
                            : " · stock is checked at the POS"}
                        </small>
                      </label>
                    </li>
                  ))}
                  {productResults.length === 0 && <li className="offer-empty">No products match "{productSearch}".</li>}
                </ul>
                {products.length > PRODUCT_RESULTS_LIMIT && productResults.length === PRODUCT_RESULTS_LIMIT && (
                  <small>Showing the first {PRODUCT_RESULTS_LIMIT}. Search to narrow down.</small>
                )}
              </div>
            ) : (
              <ul className="offer-option-list offer-category-list">
                {categoryOptions.map((category) => (
                  <li key={category}>
                    <label>
                      <input type="checkbox" checked={form.categories.includes(category)} onChange={() => toggleIn("categories", category)} />
                      <span>{category}</span>
                      <small>{products.filter((product) => normalizeValue(product.category) === normalizeValue(category)).length} products</small>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {showErrors.targets && <span className="product-edit-error">{showErrors.targets}</span>}
          </fieldset>

          {form.type === "price_cut" && (
            <>
              <label>How to cut the price
                <select value={params.mode} onChange={(event) => setParam("mode", event.target.value)} aria-invalid={Boolean(showErrors.mode)}>
                  {PRICE_CUT_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
                </select>
                {showErrors.mode && <span className="product-edit-error">{showErrors.mode}</span>}
              </label>
              <label>
                {params.mode === "new_price" ? "New price (KES)" : params.mode === "amount_off" ? "Amount off each item (KES)" : "Percentage off (%)"}
                <input type="number" inputMode="numeric" min="1" step="1" value={params.value} onChange={(event) => setParam("value", event.target.value)} aria-invalid={Boolean(showErrors.value)} />
                {showErrors.value && <span className="product-edit-error">{showErrors.value}</span>}
              </label>
            </>
          )}

          {form.type === "bundle" && (
            <>
              <label>Items in the bundle
                <input type="number" inputMode="numeric" min="2" step="1" value={params.quantity} onChange={(event) => setParam("quantity", event.target.value)} aria-invalid={Boolean(showErrors.quantity)} />
                <small>Customers can mix any eligible products, or repeat one.</small>
                {showErrors.quantity && <span className="product-edit-error">{showErrors.quantity}</span>}
              </label>
              <label>Price for all {Number(params.quantity) || "N"} items together (KES)
                <input type="number" inputMode="numeric" min="1" step="1" value={params.bundlePrice} onChange={(event) => setParam("bundlePrice", event.target.value)} aria-invalid={Boolean(showErrors.bundlePrice)} />
                {showErrors.bundlePrice && <span className="product-edit-error">{showErrors.bundlePrice}</span>}
              </label>
            </>
          )}

          {form.type === "buy_get_free" && (
            <>
              <label>Customer pays for
                <input type="number" inputMode="numeric" min="1" step="1" value={params.buyQty} onChange={(event) => setParam("buyQty", event.target.value)} aria-invalid={Boolean(showErrors.buyQty)} />
                {showErrors.buyQty && <span className="product-edit-error">{showErrors.buyQty}</span>}
              </label>
              <label>And gets this many free
                <input type="number" inputMode="numeric" min="1" step="1" value={params.freeQty} onChange={(event) => setParam("freeQty", event.target.value)} aria-invalid={Boolean(showErrors.freeQty)} />
                {showErrors.freeQty && <span className="product-edit-error">{showErrors.freeQty}</span>}
              </label>
              <label className="span-2">The free item is
                <select value={params.freeFrom} onChange={(event) => setParam("freeFrom", event.target.value)} aria-invalid={Boolean(showErrors.freeFrom)}>
                  {FREE_FROM_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                {showErrors.freeFrom && <span className="product-edit-error">{showErrors.freeFrom}</span>}
              </label>
            </>
          )}

          <label>Starts
            <input type="datetime-local" value={toLocalInput(form.startAt)} onChange={(event) => set({ startAt: fromLocalInput(event.target.value) || new Date() })} />
            <small>Leave as now to start straight away.</small>
          </label>

          <fieldset className="offer-fieldset">
            <legend>Ends</legend>
            <div className="offer-segmented offer-presets">
              {[...EXPIRY_PRESETS, { value: "custom", label: "Pick a date" }].map((preset) => (
                <label key={preset.value} className={form.expiryPreset === preset.value ? "selected" : ""}>
                  <input
                    type="radio"
                    name="offer-expiry"
                    value={preset.value}
                    checked={form.expiryPreset === preset.value}
                    onChange={() => set({ expiryPreset: preset.value, endAt: form.endAt || endValue })}
                  />
                  {preset.label}
                </label>
              ))}
            </div>
            {form.expiryPreset === "custom" && (
              <input
                type="datetime-local"
                aria-label="End date and time"
                value={toLocalInput(form.endAt)}
                min={toLocalInput(new Date())}
                onChange={(event) => set({ endAt: fromLocalInput(event.target.value) })}
                aria-invalid={Boolean(showErrors.endAt)}
              />
            )}
            {endValue && <small>Ends {endValue.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" })}</small>}
            {showErrors.endAt && <span className="product-edit-error">{showErrors.endAt}</span>}
          </fieldset>

          <label className="product-edit-check span-2">
            <input type="checkbox" checked={form.showInBanner} onChange={(event) => set({ showInBanner: event.target.checked })} />
            Show in the homepage banner
          </label>
          {form.showInBanner && otherOffers.some((other) => other.showInBanner && other.id !== form.id) && (
            <p className="span-2 product-edit-note">
              Saving replaces {otherOffers.filter((other) => other.showInBanner && other.id !== form.id).map((other) => `"${other.name}"`).join(", ")} in the banner.
            </p>
          )}

          {form.showInBanner && (
            <fieldset className="span-2 offer-fieldset">
              <legend>Banner look</legend>
              <div className="offer-banner-controls">
                <label>Background
                  <input type="color" value={form.bannerStyle.background} onChange={(event) => setBannerStyle({ background: event.target.value })} />
                </label>
                <label>Text
                  <input type="color" value={form.bannerStyle.textColor} onChange={(event) => setBannerStyle({ textColor: event.target.value })} />
                </label>
                <label>Accent
                  <input type="color" value={form.bannerStyle.accentColor} onChange={(event) => setBannerStyle({ accentColor: event.target.value })} />
                </label>
                <label>Effect
                  <select value={form.bannerStyle.effect} onChange={(event) => setBannerStyle({ effect: event.target.value })}>
                    {BANNER_EFFECTS.map((effect) => <option key={effect.value} value={effect.value}>{effect.label}</option>)}
                  </select>
                </label>
              </div>
              <div className="offer-segmented" role="radiogroup" aria-label="Text alignment">
                {BANNER_ALIGNMENTS.map((align) => (
                  <label key={align} className={form.bannerStyle.align === align ? "selected" : ""}>
                    <input type="radio" name="banner-align" value={align} checked={form.bannerStyle.align === align} onChange={() => setBannerStyle({ align })} />
                    {align.charAt(0).toUpperCase() + align.slice(1)}
                  </label>
                ))}
                <button type="button" className="offer-banner-reset" onClick={() => setBannerStyle(DEFAULT_BANNER_STYLE)}>Reset look</button>
              </div>
              <small>Live preview — this is how the banner appears above the homepage carousel.</small>
              <div className="offer-banner-preview">
                <OfferBannerView offer={{ ...buildOfferDoc(draft), id: form.id || "preview" }} now={new Date()} preview />
              </div>
            </fieldset>
          )}

          <section className="span-2 offer-preview" aria-live="polite">
            <div className="offer-preview-heading">
              <h4>Preview</h4>
              {eligible.length > 1 && (
                <select value={sample?.id || ""} onChange={(event) => setSampleId(event.target.value)} aria-label="Sample product">
                  {eligible.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                </select>
              )}
            </div>
            {!sample ? (
              <p className="product-edit-note">Choose products or categories to see a preview.</p>
            ) : (
              <>
                <p className="offer-preview-deal">{describeOffer(buildOfferDoc(draft))}</p>
                {preview ? (
                  <>
                    {preview.lines.map((line) => <p key={line}>{line}</p>)}
                    <p className={preview.saving > 0 ? "offer-preview-saving" : "offer-preview-nosaving"}>
                      {preview.saving > 0
                        ? `Customer saves ${preview.savingIsMax ? "up to " : ""}${formatKes(preview.saving)}${preview.percent ? ` (-${preview.percent}%)` : ""}`
                        : "No saving on this product."}
                    </p>
                  </>
                ) : (
                  <p className="product-edit-note">Fill in the numbers to see the prices.</p>
                )}
                <small>{eligible.length} product{eligible.length === 1 ? "" : "s"} in this offer.</small>
              </>
            )}
          </section>

          {warnings.length > 0 && (
            <ul className="span-2 offer-warnings" role="status">
              {warnings.map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          )}

          {submitted && Object.keys(errors).length > 0 && (
            <p className="span-2 update-stock-error" role="alert">Fix the highlighted fields to save.</p>
          )}
          {saveError && <p className="span-2 update-stock-error" role="alert">{saveError}</p>}

          <div className="span-2 update-modal-actions product-edit-actions">
            <button type="button" className="update-cancel-btn" onClick={handleClose} disabled={saving}>Cancel</button>
            <button type="submit" className="update-action-btn update-save-btn" disabled={saving}>
              {saving ? "Saving..." : isEdit ? "Save changes" : "Create offer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default OfferForm;
