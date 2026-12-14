// POS helpers on top of the shared pricing module. Pure, so they can be tested.
import { parseCashDiscount } from "../utils/receipt.js";
import { computeCartTotals } from "./pricing.js";

// POS cart items: paid lines are keyed by product id; free picks carry `freeFor` (offer id).
export const posFreeKey = (productId, offerId) => `${productId}::free::${offerId}`;

export const priceSale = (cart, productsById, offers, now = new Date()) => computeCartTotals(
  cart.map((item) => ({
    key: item.key,
    product: productsById.get(item.id) || { id: item.id, name: item.name, price: item.price },
    quantity: item.quantity,
    freeFor: item.freeFor,
  })),
  offers,
  now
);

// Units handed over per product: paid, free, and every item in a bundle.
export const unitsByProduct = (pricing) => {
  const units = new Map();
  pricing.lines.forEach((line) => {
    const entry = units.get(line.productId) || { productId: line.productId, name: line.name, quantity: 0 };
    entry.quantity += line.quantity;
    units.set(line.productId, entry);
  });
  return units;
};

export const getPosStockIssue = (units, stockRows, shopId) => {
  const quantities = new Map(
    stockRows
      .filter((stock) => stock?.shopId === shopId)
      .map((stock) => [String(stock.productId), Number(stock.quantity) || 0])
  );
  for (const entry of units.values()) {
    const available = quantities.get(String(entry.productId)) || 0;
    if (entry.quantity > available) return { ...entry, available };
  }
  return null;
};

// Offers first, then the cash discount on the offer-adjusted total (never more than it).
export const getPosTotals = (pricing, discountInput) => {
  const { amount: discount, error } = parseCashDiscount(discountInput, pricing.total);
  return {
    regularSubtotal: pricing.regularTotal,
    offerSavings: pricing.totalSaved,
    subtotal: pricing.total,
    discount,
    discountError: error,
    total: pricing.total - discount,
  };
};

// Snapshot stored on the sale so it stays correct if the offer is later edited or deleted.
// `price` keeps its old meaning (unit price charged) for older readers.
export const buildSaleItems = (pricing) => pricing.lines.map((line) => ({
  id: line.productId,
  name: line.name,
  category: line.product?.category || "",
  image: line.product?.image || "",
  quantity: line.quantity,
  price: line.appliedPrice,
  regularPrice: line.regularPrice,
  appliedPrice: line.appliedPrice,
  lineTotal: line.lineTotal,
  saved: line.saved,
  offerId: line.offerId,
  offerName: line.offerName,
  offerType: line.offerType,
  isFree: line.isFree,
}));

export const summarizeOffers = (pricing) => pricing.offersApplied.map(({ offerId, offerName, offerType, saved }) => ({
  offerId, offerName, offerType, saved,
}));
