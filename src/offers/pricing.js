// Shared offer pricing: product cards, product page, storefront cart, WhatsApp
// messages and the POS all price through here so the numbers always match.
// Pure: callers pass in the offers they loaded.
//
// Products have a single price for every size (sizes are labels), so `size` is
// carried through to the result but never changes the price.
import { isOfferActive, offerCoversProduct, priceCutUnitPrice } from "./offerModel.js";

export const regularPriceOf = (product) => Math.max(0, Math.round(Number(product?.price ?? product?.selling_price) || 0));

export const getActiveOffers = (offers = [], now = new Date()) => offers.filter((offer) => isOfferActive(offer, now));

const createdMs = (offer) => {
  const value = offer?.createdAt;
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
};

// Saving per unit if the customer buys the smallest qualifying amount of this product.
export const unitSaving = (product, offer) => {
  const price = regularPriceOf(product);
  const p = offer.params || {};
  if (offer.type === "price_cut") return price - priceCutUnitPrice(product, p);
  if (offer.type === "bundle") {
    const quantity = Number(p.quantity) || 0;
    return quantity > 0 ? (price * quantity - Number(p.bundlePrice)) / quantity : 0;
  }
  if (offer.type === "buy_get_free") {
    const buy = Number(p.buyQty) || 0;
    const free = Number(p.freeQty) || 0;
    return buy + free > 0 ? (price * free) / (buy + free) : 0;
  }
  return 0;
};

// The single active offer that is best for the customer (ties: newest offer).
export const getOfferForProduct = (product, offers = [], now = new Date()) => {
  let best = null;
  let bestSaving = -Infinity;
  getActiveOffers(offers, now).forEach((offer) => {
    if (!offerCoversProduct(offer, product)) return;
    const saving = unitSaving(product, offer);
    if (saving > bestSaving || (saving === bestSaving && createdMs(offer) > createdMs(best))) {
      best = offer;
      bestSaving = saving;
    }
  });
  return best;
};

// Price to show for one unit. Only price cuts change the shown price; bundle and
// free-item offers keep the regular price and are returned so cards can tag them.
export const getDisplayPrice = (product, offers = [], size = null, now = new Date()) => {
  const regularPrice = regularPriceOf(product);
  const offer = getOfferForProduct(product, offers, now);
  const price = offer?.type === "price_cut" ? priceCutUnitPrice(product, offer.params) : regularPrice;
  const saving = regularPrice - price;
  return {
    size,
    regularPrice,
    price,
    saving,
    percentOff: regularPrice && saving > 0 ? Math.round((saving / regularPrice) * 100) : 0,
    offer,
    tag: offer?.type === "price_cut" && saving > 0
      ? (offer.params.mode === "percent_off" ? `-${Math.round(Number(offer.params.value))}%` : "SALE")
      : null,
  };
};

const offerFields = (offer) => ({
  offerId: offer?.id ?? null,
  offerName: offer?.name ?? null,
  offerType: offer?.type ?? null,
});

// Split `amount` across `weights` in whole shillings; the last share takes the remainder.
const splitWhole = (amount, weights) => {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let allocated = 0;
  return weights.map((weight, index) => {
    if (index === weights.length - 1) return amount - allocated;
    const share = totalWeight ? Math.floor((amount * weight) / totalWeight) : 0;
    allocated += share;
    return share;
  });
};

/**
 * Prices a cart.
 *
 * lines: [{ key?, product, quantity, size? }] where quantity is the number of units PAID for.
 * A free item picked by the customer or cashier for an "any_in_offer" offer is passed as
 * { key?, product, quantity, freeFor: offerId }.
 *
 * Returns { lines, regularTotal, total, totalSaved, offersApplied, pendingFreeChoices, rejectedFreeChoices }.
 * Every returned line has regularPrice, appliedPrice, lineTotal, saved, offerId, offerName,
 * offerType and isFree. Line totals are whole shillings and add up exactly to `total`.
 */
export const computeCartTotals = (lines = [], offers = [], now = new Date()) => {
  const active = getActiveOffers(offers, now);
  const paid = [];
  const choices = [];
  lines.forEach((line, index) => {
    const quantity = Math.max(0, Math.floor(Number(line.quantity) || 0));
    if (!quantity || !line.product) return;
    const base = {
      key: line.key ?? line.product.id ?? String(index),
      product: line.product,
      productId: line.product.id,
      name: line.product.name,
      size: line.size ?? null,
      quantity,
      regularPrice: regularPriceOf(line.product),
    };
    if (line.freeFor) choices.push({ ...base, freeFor: line.freeFor });
    else paid.push({ ...base, offer: getOfferForProduct(line.product, active, now) });
  });

  const results = new Map(); // key -> computed line
  const extraLines = []; // automatic free lines, placed after their paid line
  const put = (line, lineTotal, offer, extra = {}) => {
    const regularTotal = line.regularPrice * line.quantity;
    results.set(line.key, {
      key: line.key,
      productId: line.productId,
      name: line.name,
      size: line.size,
      quantity: line.quantity,
      regularPrice: line.regularPrice,
      appliedPrice: line.quantity ? Math.round((lineTotal / line.quantity) * 100) / 100 : 0,
      lineTotal,
      regularTotal,
      saved: regularTotal - lineTotal,
      isFree: false,
      ...offerFields(offer),
      product: line.product,
      ...extra,
    });
  };

  const groups = new Map(); // bundle / any_in_offer offer id -> { offer, lines }
  paid.forEach((line) => {
    const { offer } = line;
    if (!offer) { put(line, line.regularPrice * line.quantity, null); return; }
    if (offer.type === "price_cut") {
      put(line, priceCutUnitPrice(line.product, offer.params) * line.quantity, offer);
      return;
    }
    if (offer.type === "buy_get_free" && offer.params.freeFrom !== "any_in_offer") {
      put(line, line.regularPrice * line.quantity, offer);
      const freeUnits = Math.floor(line.quantity / Number(offer.params.buyQty)) * Number(offer.params.freeQty);
      if (freeUnits > 0) {
        extraLines.push({
          afterKey: line.key,
          line: {
            key: `${line.key}::free`,
            productId: line.productId,
            name: line.name,
            size: line.size,
            quantity: freeUnits,
            regularPrice: line.regularPrice,
            appliedPrice: 0,
            lineTotal: 0,
            regularTotal: line.regularPrice * freeUnits,
            saved: line.regularPrice * freeUnits,
            isFree: true,
            freeForKey: line.key,
            ...offerFields(offer),
            product: line.product,
          },
        });
      }
      return;
    }
    const group = groups.get(offer.id) || { offer, lines: [] };
    group.lines.push(line);
    groups.set(offer.id, group);
  });

  const pendingFreeChoices = [];
  const rejectedFreeChoices = [];
  const usedChoices = new Set();

  groups.forEach(({ offer, lines: groupLines }) => {
    if (offer.type === "bundle") {
      const size = Number(offer.params.quantity);
      const bundlePrice = Number(offer.params.bundlePrice);
      // Highest-priced units first, then fill sets of `size`.
      const units = groupLines
        .flatMap((line, order) => Array.from({ length: line.quantity }, () => ({ line, order })))
        .sort((a, b) => b.line.regularPrice - a.line.regularPrice || a.order - b.order);
      const totals = new Map(groupLines.map((line) => [line.key, 0]));
      const inBundle = new Set();
      const fullSets = Math.floor(units.length / size);
      for (let set = 0; set < fullSets; set += 1) {
        const setUnits = units.slice(set * size, (set + 1) * size);
        const setRegular = setUnits.reduce((sum, unit) => sum + unit.line.regularPrice, 0);
        const perLine = new Map();
        setUnits.forEach(({ line }) => perLine.set(line.key, (perLine.get(line.key) || 0) + line.regularPrice));
        if (setRegular > bundlePrice) {
          const keys = [...perLine.keys()];
          splitWhole(bundlePrice, keys.map((key) => perLine.get(key))).forEach((share, index) => {
            totals.set(keys[index], totals.get(keys[index]) + share);
            inBundle.add(keys[index]);
          });
        } else {
          perLine.forEach((amount, key) => totals.set(key, totals.get(key) + amount));
        }
      }
      units.slice(fullSets * size).forEach(({ line }) => totals.set(line.key, totals.get(line.key) + line.regularPrice));
      groupLines.forEach((line) => put(line, totals.get(line.key), inBundle.has(line.key) ? offer : null));
      return;
    }

    // buy_get_free, any_in_offer: paid lines at regular price, picked items free up to the entitlement.
    groupLines.forEach((line) => put(line, line.regularPrice * line.quantity, offer));
    const paidUnits = groupLines.reduce((sum, line) => sum + line.quantity, 0);
    let remaining = Math.floor(paidUnits / Number(offer.params.buyQty)) * Number(offer.params.freeQty);
    choices.filter((choice) => choice.freeFor === offer.id).forEach((choice) => {
      usedChoices.add(choice);
      if (!offerCoversProduct(offer, choice.product)) {
        rejectedFreeChoices.push({ key: choice.key, offerId: offer.id, reason: "not_in_offer", quantity: choice.quantity });
        return;
      }
      const freeUnits = Math.min(choice.quantity, remaining);
      remaining -= freeUnits;
      if (freeUnits < choice.quantity) {
        rejectedFreeChoices.push({ key: choice.key, offerId: offer.id, reason: "not_entitled", quantity: choice.quantity - freeUnits });
      }
      if (freeUnits > 0) {
        results.set(choice.key, {
          key: choice.key,
          productId: choice.productId,
          name: choice.name,
          size: choice.size,
          quantity: freeUnits,
          regularPrice: choice.regularPrice,
          appliedPrice: 0,
          lineTotal: 0,
          regularTotal: choice.regularPrice * freeUnits,
          saved: choice.regularPrice * freeUnits,
          isFree: true,
          ...offerFields(offer),
          product: choice.product,
        });
      }
    });
    if (remaining > 0) pendingFreeChoices.push({ ...offerFields(offer), offer, count: remaining });
  });

  // Free picks whose offer no longer applies (expired, removed, or the bought item left the cart).
  choices.filter((choice) => !usedChoices.has(choice)).forEach((choice) => {
    rejectedFreeChoices.push({ key: choice.key, offerId: choice.freeFor, reason: "offer_not_applied", quantity: choice.quantity });
  });

  // Keep the caller's order, with automatic free lines right after their paid line.
  const ordered = [];
  lines.forEach((line, index) => {
    const key = line.key ?? line.product?.id ?? String(index);
    if (results.has(key)) ordered.push(results.get(key));
    extraLines.filter((extra) => extra.afterKey === key).forEach((extra) => ordered.push(extra.line));
  });

  const total = ordered.reduce((sum, line) => sum + line.lineTotal, 0);
  const regularTotal = ordered.reduce((sum, line) => sum + line.regularTotal, 0);
  const applied = new Map();
  ordered.forEach((line) => {
    if (!line.offerId || line.saved <= 0) return;
    const entry = applied.get(line.offerId) || { offerId: line.offerId, offerName: line.offerName, offerType: line.offerType, saved: 0 };
    entry.saved += line.saved;
    applied.set(line.offerId, entry);
  });

  return {
    lines: ordered,
    regularTotal,
    total,
    totalSaved: regularTotal - total,
    offersApplied: [...applied.values()],
    pendingFreeChoices,
    rejectedFreeChoices,
  };
};
