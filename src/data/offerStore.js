import { useEffect, useMemo, useSyncExternalStore } from "react";
import { collection, getDocs, query, Timestamp, where } from "firebase/firestore";
import { db } from "../../firebase/firebaseConfig.js";
import { PRODUCT_TTL_MS } from "./productStoreCore.js";
import { toDate } from "../offers/offerModel.js";

export const STOREFRONT_OFFER_TYPES = ["price_cut", "bundle", "buy_get_free"];

// Offers not yet expired, cached alongside the product cache (same freshness window).
// Paused and scheduled offers are filtered by the pricing module at render time.
let offers = [];
let updatedAt = 0;
let inFlight = null;
let boundaryTimer = null;
const listeners = new Set();

const notify = () => listeners.forEach((listener) => listener());

// Re-render once when the next offer starts or ends, so prices update without a reload.
const scheduleBoundary = () => {
  window.clearTimeout(boundaryTimer);
  const nowMs = Date.now();
  const next = offers
    .flatMap((offer) => [toDate(offer.startAt), toDate(offer.endAt)])
    .map((date) => date?.getTime())
    .filter((ms) => ms > nowMs)
    .sort((a, b) => a - b)[0];
  if (!next) return;
  boundaryTimer = window.setTimeout(() => {
    offers = [...offers]; // new snapshot so subscribers re-render
    notify();
    scheduleBoundary();
  }, Math.min(next - nowMs + 50, 2 ** 31 - 1));
};

const fetchOffers = async () => {
  try {
    const snapshot = await getDocs(query(collection(db, "offers"), where("endAt", ">", Timestamp.now())));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  } catch (error) {
    // Offers are optional: the store keeps working at regular prices.
    console.warn("Offers unavailable, showing regular prices.", error?.code || error);
    return null;
  }
};

export const loadOffers = () => {
  if (updatedAt && Date.now() - updatedAt < PRODUCT_TTL_MS) return Promise.resolve(offers);
  if (inFlight) return inFlight;
  inFlight = fetchOffers().then((fresh) => {
    updatedAt = Date.now();
    if (fresh) offers = fresh;
    scheduleBoundary();
    notify();
    return offers;
  }).finally(() => { inFlight = null; });
  return inFlight;
};

export const getCachedOffers = () => offers;
export const invalidateOffers = () => { updatedAt = 0; };

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// Offers for storefront pricing; loads them once if the cache is cold or stale.
export const useStorefrontOffers = () => {
  const all = useSyncExternalStore(subscribe, getCachedOffers);
  useEffect(() => { loadOffers(); }, []);
  return useMemo(() => all.filter((offer) => STOREFRONT_OFFER_TYPES.includes(offer.type)), [all]);
};

const isLoaded = () => updatedAt > 0;

// True once the first offers fetch has finished (successfully or not).
export const useOffersLoaded = () => useSyncExternalStore(subscribe, isLoaded);
