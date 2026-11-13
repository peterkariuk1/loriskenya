// What the bundle and buy-get-free cards show. Prices come from pricing.js.
import { getEligibleProducts, priceCutUnitPrice, toDate } from "./offerModel.js";
import { computeCartTotals, getActiveOffers, regularPriceOf } from "./pricing.js";

const MAX_STACK = 4;

// Bundle: the exact products when the offer names exactly N of them, otherwise up to
// three in-stock samples marked "mix & match". Example pricing uses those units.
export const getBundleShowcase = (offer, products) => {
  const size = Number(offer.params?.quantity) || 0;
  const eligible = getEligibleProducts(offer, products, { inStockOnly: true });
  if (!eligible.length || size < 2) return null;
  const ids = offer.targetType === "products" ? offer.productIds || [] : [];
  const exact = ids.length === size && size <= MAX_STACK && ids.every((id) => eligible.some((product) => product.id === id));
  const featured = exact
    ? ids.map((id) => eligible.find((product) => product.id === id))
    : eligible.slice(0, Math.min(3, eligible.length));
  const units = Array.from({ length: size }, (_, index) => featured[index % featured.length]);
  const counts = new Map();
  units.forEach((product) => counts.set(product, (counts.get(product) || 0) + 1));
  const example = computeCartTotals([...counts].map(([product, quantity]) => ({ product, quantity })), [offer]);
  return {
    type: "bundle",
    size,
    eligible,
    featured,
    isMixMatch: !exact,
    bundlePrice: Number(offer.params.bundlePrice),
    regularTotal: example.regularTotal,
    saving: example.totalSaved,
  };
};

// Buy-get-free: one paid product (the first in stock), shown buyQty times, plus either the
// same product as the free unit or a "pick your free scent" area with in-stock samples.
export const getGiftShowcase = (offer, products) => {
  const buyQty = Number(offer.params?.buyQty) || 0;
  const freeQty = Number(offer.params?.freeQty) || 0;
  const eligible = getEligibleProducts(offer, products, { inStockOnly: true });
  if (!eligible.length || !buyQty || !freeQty) return null;
  const paid = eligible[0];
  const pickFree = offer.params.freeFrom === "any_in_offer";
  const lines = [{ key: "paid", product: paid, quantity: buyQty }];
  if (pickFree) {
    const priciest = [...eligible].sort((a, b) => regularPriceOf(b) - regularPriceOf(a))[0];
    lines.push({ key: "free", product: priciest, quantity: freeQty, freeFor: offer.id });
  }
  const example = computeCartTotals(lines, [offer]);
  return {
    type: "gift",
    buyQty,
    freeQty,
    pickFree,
    eligible,
    paid,
    freeSamples: pickFree ? eligible.slice(0, 3) : [paid],
    isMixMatch: eligible.length > 1,
    saving: example.totalSaved,
  };
};

export const getOfferShowcase = (offer, products) => {
  if (offer.type === "bundle") return getBundleShowcase(offer, products);
  if (offer.type === "buy_get_free") return getGiftShowcase(offer, products);
  return null;
};

const createdMs = (offer) => toDate(offer.createdAt)?.getTime() || 0;

/**
 * Everything the "Special offers" grid shows, newest offer first, with no type given priority
 * and no cap. Bundles and buy-get-free offers become one card each; a price cut lists its
 * in-stock products (each product once). Offers with no in-stock eligible products are skipped.
 * The banner switch plays no part here.
 */
export const getSpecialOfferEntries = (offers, products, now = new Date()) => {
  const entries = [];
  const shownProducts = new Set();
  getActiveOffers(offers, now)
    .sort((a, b) => createdMs(b) - createdMs(a) || String(a.id).localeCompare(String(b.id)))
    .forEach((offer) => {
      if (offer.type === "price_cut") {
        getEligibleProducts(offer, products, { inStockOnly: true })
          .filter((product) => priceCutUnitPrice(product, offer.params) < regularPriceOf(product))
          .forEach((product) => {
            if (shownProducts.has(product.id)) return;
            shownProducts.add(product.id);
            entries.push({ key: `${offer.id}:${product.id}`, kind: "product", offer, product });
          });
        return;
      }
      const showcase = getOfferShowcase(offer, products);
      if (showcase) entries.push({ key: offer.id, kind: offer.type, offer, showcase });
    });
  return entries;
};
