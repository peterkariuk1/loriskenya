// Offers: data shape, computed status, validation and preview math.
// Pure (no Firestore) so the admin form, storefront and POS can share it.
//
// Products have one `price` and one `stockQuantity`; `quantities` are size labels
// only (e.g. "50ml 100ml") with no price or stock of their own, so all offer math
// is per product and applies equally to every size.
import { normalizeValue } from "../utils/storefrontCategories.js";
import { isProductAvailable } from "../utils/inventory.js";

export const OFFER_NAME_MAX = 40;

export const OFFER_TYPES = [
  { value: "price_cut", label: "Price cut" },
  { value: "bundle", label: "Bundle" },
  { value: "buy_get_free", label: "Buy X, get Y free" },
];

export const PRICE_CUT_MODES = [
  { value: "new_price", label: "Set a new price (one product only)" },
  { value: "amount_off", label: "Take off a fixed amount (KES)" },
  { value: "percent_off", label: "Take off a percentage (%)" },
];

export const FREE_FROM_OPTIONS = [
  { value: "same_product", label: "The same product" },
  { value: "any_in_offer", label: "Any product in this offer (customer or cashier picks)" },
];

export const DEFAULT_PARAMS = {
  price_cut: { mode: "percent_off", value: "" },
  bundle: { quantity: "2", bundlePrice: "" },
  buy_get_free: { buyQty: "2", freeQty: "1", freeFrom: "same_product" },
};

// Homepage banner look, edited live in the admin form.
export const BANNER_ALIGNMENTS = ["left", "center", "right"];
export const BANNER_EFFECTS = [
  { value: "none", label: "None" },
  { value: "shimmer", label: "Shimmer" },
  { value: "glow", label: "Gold glow" },
  { value: "gradient", label: "Moving gradient" },
];
export const DEFAULT_BANNER_STYLE = {
  background: "#1A1A1A",
  textColor: "#F5EFE0",
  accentColor: "#BA9C60",
  align: "center",
  effect: "shimmer",
};
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export const normalizeBannerStyle = (style) => {
  const merged = { ...DEFAULT_BANNER_STYLE, ...(style || {}) };
  return {
    background: HEX_COLOR.test(merged.background) ? merged.background : DEFAULT_BANNER_STYLE.background,
    textColor: HEX_COLOR.test(merged.textColor) ? merged.textColor : DEFAULT_BANNER_STYLE.textColor,
    accentColor: HEX_COLOR.test(merged.accentColor) ? merged.accentColor : DEFAULT_BANNER_STYLE.accentColor,
    align: BANNER_ALIGNMENTS.includes(merged.align) ? merged.align : DEFAULT_BANNER_STYLE.align,
    effect: BANNER_EFFECTS.some((effect) => effect.value === merged.effect) ? merged.effect : DEFAULT_BANNER_STYLE.effect,
  };
};

const DAY_MS = 24 * 60 * 60 * 1000;
export const EXPIRY_PRESETS = [
  { value: "1w", label: "1 week", apply: (start) => new Date(start.getTime() + 7 * DAY_MS) },
  { value: "2w", label: "2 weeks", apply: (start) => new Date(start.getTime() + 14 * DAY_MS) },
  {
    value: "1m",
    label: "1 month",
    apply: (start) => { const end = new Date(start); end.setMonth(end.getMonth() + 1); return end; },
  },
];

// Accepts Firestore Timestamps, Dates, millis or date strings.
export const toDate = (value) => {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const STATUS = { SCHEDULED: "Scheduled", ACTIVE: "Active", PAUSED: "Paused", EXPIRED: "Expired" };

// Computed on every render; nothing is stored or scheduled.
export const getOfferStatus = (offer, now = new Date()) => {
  const end = toDate(offer?.endAt);
  const start = toDate(offer?.startAt);
  if (!end || end.getTime() <= now.getTime()) return STATUS.EXPIRED;
  if (offer.paused) return STATUS.PAUSED;
  if (start && start.getTime() > now.getTime()) return STATUS.SCHEDULED;
  return STATUS.ACTIVE;
};

export const isOfferActive = (offer, now = new Date()) => getOfferStatus(offer, now) === STATUS.ACTIVE;

const millis = (value) => toDate(value)?.getTime() || 0;

// The one offer for the homepage banner. Admin saves keep a single offer switched on;
// if two ever are (a race, or data from before that rule), the most recently selected wins,
// then the one ending soonest, then the newest.
export const pickBannerOffer = (offers = [], now = new Date()) => offers
  .filter((offer) => offer.showInBanner && isOfferActive(offer, now))
  .sort((a, b) => (
    millis(b.bannerSelectedAt) - millis(a.bannerSelectedAt)
    || millis(a.endAt) - millis(b.endAt)
    || millis(b.createdAt) - millis(a.createdAt)
  ))[0] || null;

export const offerCoversProduct = (offer, product) => {
  if (!offer || !product) return false;
  if (offer.targetType === "categories") {
    const category = normalizeValue(product.category);
    return Boolean(category) && (offer.categories || []).some((item) => normalizeValue(item) === category);
  }
  return (offer.productIds || []).includes(product.id);
};

export const getEligibleProducts = (offer, products, { inStockOnly = false } = {}) => products.filter((product) => (
  offerCoversProduct(offer, product) && (!inStockOnly || isProductAvailable(product))
));

const toWhole = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
};
const isPositiveInt = (value) => Number.isInteger(toWhole(value)) && toWhole(value) > 0;
const regularPrice = (product) => Math.max(0, Math.round(Number(product?.price) || 0));

// Unit price after a price cut, in whole shillings, never below 0 or above the regular price.
export const priceCutUnitPrice = (product, params) => {
  const price = regularPrice(product);
  const value = toWhole(params?.value);
  if (!Number.isFinite(value) || value <= 0) return price;
  let next = price;
  if (params.mode === "new_price") next = value;
  else if (params.mode === "amount_off") next = price - value;
  else if (params.mode === "percent_off") next = Math.round(price * (1 - value / 100));
  return Math.min(price, Math.max(0, Math.round(next)));
};

export const formatKes = (value) => `KES ${Math.round(Number(value) || 0).toLocaleString("en-KE")}`;

// One-line, customer-facing description of the deal.
export const describeOffer = (offer) => {
  const p = offer?.params || {};
  if (offer?.type === "price_cut") {
    if (p.mode === "percent_off") return `${Number(p.value)}% off`;
    if (p.mode === "amount_off") return `${formatKes(p.value)} off`;
    return `Now ${formatKes(p.value)}`;
  }
  if (offer?.type === "bundle") return `${Number(p.quantity)} for ${formatKes(p.bundlePrice)}`;
  if (offer?.type === "buy_get_free") {
    const free = p.freeFrom === "any_in_offer" ? "pick" : "get";
    return `Buy ${Number(p.buyQty)}, ${free} ${Number(p.freeQty)} free`;
  }
  return "";
};

export const describeTargets = (offer, products = []) => {
  if (offer?.targetType === "categories") return (offer.categories || []).join(", ") || "No categories";
  const ids = offer?.productIds || [];
  if (ids.length === 0) return "No products";
  const names = ids.map((id) => products.find((product) => product.id === id)?.name || "Deleted product");
  return names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
};

// Worked example for the admin form, using one sample product.
export const previewOffer = (offer, sample, eligible = [], stockAvailabilityKnown = true) => {
  if (!sample) return null;
  const price = regularPrice(sample);
  const p = offer.params || {};
  if (offer.type === "price_cut") {
    const now = priceCutUnitPrice(sample, p);
    const saving = price - now;
    return {
      lines: [`${sample.name}: ${formatKes(price)} → ${formatKes(now)} (every size)`],
      saving,
      percent: price ? Math.round((saving / price) * 100) : 0,
    };
  }
  if (offer.type === "bundle") {
    const quantity = toWhole(p.quantity);
    const bundlePrice = toWhole(p.bundlePrice);
    if (!isPositiveInt(quantity) || !Number.isFinite(bundlePrice)) return null;
    const regular = price * quantity;
    return {
      lines: [
        `${quantity} × ${sample.name}: ${formatKes(regular)} → ${formatKes(bundlePrice)}`,
        eligible.length > 1 ? `Customers can mix any ${quantity} of the ${eligible.length} eligible products.` : null,
      ].filter(Boolean),
      saving: regular - bundlePrice,
    };
  }
  if (offer.type === "buy_get_free") {
    const buyQty = toWhole(p.buyQty);
    const freeQty = toWhole(p.freeQty);
    if (!isPositiveInt(buyQty) || !isPositiveInt(freeQty)) return null;
    if (p.freeFrom === "any_in_offer") {
      if (!stockAvailabilityKnown) {
        return {
          lines: [
            `Pay for ${buyQty} × ${sample.name} (${formatKes(price * buyQty)}), then pick ${freeQty} free eligible item${freeQty === 1 ? "" : "s"}.`,
            "The POS checks availability in the selected shop before completing the sale.",
          ],
        };
      }
      const inStock = eligible.filter(isProductAvailable);
      const top = Math.max(0, ...inStock.map(regularPrice));
      return {
        lines: [
          `Pay for ${buyQty} × ${sample.name} (${formatKes(price * buyQty)}), then pick ${freeQty} free from ${inStock.length} in-stock products.`,
          inStock.length ? `Free item worth up to ${formatKes(top)} each.` : "No eligible products are in stock right now.",
        ],
        saving: top * freeQty,
        savingIsMax: true,
      };
    }
    return {
      lines: [`Pay for ${buyQty} × ${sample.name} (${formatKes(price * buyQty)}), take ${buyQty + freeQty} home.`],
      saving: price * freeQty,
    };
  }
  return null;
};

// Errors block saving; warnings are shown but allowed.
export const validateOffer = (offer, { products = [], otherOffers = [], now = new Date() } = {}) => {
  const errors = {};
  const warnings = [];
  const name = String(offer.name || "").trim();
  if (!name) errors.name = "Give the offer a name.";
  else if (name.length > OFFER_NAME_MAX) errors.name = `Keep the name to ${OFFER_NAME_MAX} characters or fewer.`;

  if (!OFFER_TYPES.some((type) => type.value === offer.type)) errors.type = "Choose an offer type.";

  const byCategory = offer.targetType === "categories";
  if (byCategory ? !(offer.categories || []).length : !(offer.productIds || []).length) {
    errors.targets = byCategory ? "Choose at least one category." : "Choose at least one product.";
  }

  const eligible = getEligibleProducts(offer, products);
  const prices = eligible.map(regularPrice);
  const lowest = prices.length ? Math.min(...prices) : 0;
  const highest = prices.length ? Math.max(...prices) : 0;
  const p = offer.params || {};

  if (offer.type === "price_cut") {
    const value = toWhole(p.value);
    if (!PRICE_CUT_MODES.some((mode) => mode.value === p.mode)) errors.mode = "Choose how to cut the price.";
    else if (p.mode === "new_price" && (byCategory || (offer.productIds || []).length !== 1)) {
      errors.mode = "A new price can only be set when exactly one product is targeted.";
    }
    if (!isPositiveInt(value)) errors.value = "Enter a whole number above 0.";
    else if (p.mode === "percent_off" && value >= 100) errors.value = "Percentage must be between 1 and 99.";
    else if (p.mode === "new_price" && eligible.length === 1 && value >= lowest) {
      errors.value = `New price must be below the current price (${formatKes(lowest)}).`;
    } else if (p.mode === "amount_off" && eligible.length && value >= lowest) {
      errors.value = `Amount off must be below the cheapest targeted price (${formatKes(lowest)}).`;
    }
  }

  if (offer.type === "bundle") {
    const quantity = toWhole(p.quantity);
    const bundlePrice = toWhole(p.bundlePrice);
    if (!isPositiveInt(quantity) || quantity < 2) errors.quantity = "A bundle needs at least 2 items.";
    if (!isPositiveInt(bundlePrice)) errors.bundlePrice = "Enter a whole number of shillings above 0.";
    else if (isPositiveInt(quantity) && eligible.length) {
      if (bundlePrice >= quantity * highest) {
        errors.bundlePrice = `Bundle price must be below ${formatKes(quantity * highest)} (${quantity} × the highest targeted price) or it never saves anything.`;
      } else if (bundlePrice >= quantity * lowest) {
        warnings.push(`Some mixes cost less than ${formatKes(bundlePrice)} at regular price (${quantity} × ${formatKes(lowest)}); those carts simply won't get the bundle.`);
      }
    }
  }

  if (offer.type === "buy_get_free") {
    if (!isPositiveInt(p.buyQty)) errors.buyQty = "Enter a whole number above 0.";
    if (!isPositiveInt(p.freeQty)) errors.freeQty = "Enter a whole number above 0.";
    if (!FREE_FROM_OPTIONS.some((option) => option.value === p.freeFrom)) errors.freeFrom = "Choose where the free item comes from.";
  }

  const start = toDate(offer.startAt) || now;
  const end = toDate(offer.endAt);
  if (!end) errors.endAt = "Choose when the offer ends.";
  else if (end.getTime() <= now.getTime()) errors.endAt = "The end must be in the future.";
  else if (end.getTime() <= start.getTime()) errors.endAt = "The end must be after the start.";

  // Overlap with other offers that are live or still to come.
  const overlapping = otherOffers.filter((other) => (
    other.id !== offer.id
    && [STATUS.ACTIVE, STATUS.SCHEDULED].includes(getOfferStatus(other, now))
    && eligible.some((product) => offerCoversProduct(other, product))
  ));
  overlapping.forEach((other) => {
    const shared = eligible.filter((product) => offerCoversProduct(other, product));
    const names = shared.slice(0, 3).map((product) => product.name).join(", ");
    warnings.push(
      `"${other.name}" (${getOfferStatus(other, now).toLowerCase()}) also covers ${names}${shared.length > 3 ? ` and ${shared.length - 3} more` : ""}. Customers get whichever offer saves them more.`
    );
  });

  return { errors, warnings, eligible };
};

// Firestore document from validated form values (dates as JS Dates; the caller converts).
export const buildOfferDoc = (offer) => {
  const p = offer.params || {};
  const params = offer.type === "price_cut"
    ? { mode: p.mode, value: Number(p.value) }
    : offer.type === "bundle"
      ? { quantity: Number(p.quantity), bundlePrice: Number(p.bundlePrice) }
      : { buyQty: Number(p.buyQty), freeQty: Number(p.freeQty), freeFrom: p.freeFrom };
  const byCategory = offer.targetType === "categories";
  return {
    name: String(offer.name).trim(),
    type: offer.type,
    targetType: byCategory ? "categories" : "products",
    productIds: byCategory ? [] : [...(offer.productIds || [])],
    categories: byCategory ? [...(offer.categories || [])] : [],
    params,
    showInBanner: Boolean(offer.showInBanner),
    bannerStyle: normalizeBannerStyle(offer.bannerStyle),
    paused: Boolean(offer.paused),
    startAt: toDate(offer.startAt),
    endAt: toDate(offer.endAt),
  };
};
