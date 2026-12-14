import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
} from "firebase/firestore";
import { db } from "../../firebase/firebaseConfig.js";
import { canTransferStock, isSuperAdmin } from "../utils/adminAccess.js";
import { getShopDisplayName } from "../utils/shopLabels.js";
import RequestState from "./RequestState.js";
import "../styles/stockTools.css";

const pageSize = 100;

const toDate = (value) => {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDate = (value) => {
  const date = toDate(value);
  return date ? date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" }) : "Date unavailable";
};

function StockTransfers({ actor }) {
  const superAdmin = isSuperAdmin(actor?.profile);
  const canView = canTransferStock(actor?.profile);
  const [shops, setShops] = useState([]);
  const [shopFilter, setShopFilter] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [transfers, setTransfers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [validationError, setValidationError] = useState("");
  const [shopsError, setShopsError] = useState(null);
  const [shopsRetry, setShopsRetry] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const cursors = useRef({ all: null, from: null, to: null });
  const requestId = useRef(0);

  useEffect(() => {
    let active = true;
    if (!superAdmin) return () => { active = false; };
    setShopsError(null);
    getDocs(query(collection(db, "shops"), orderBy("name")))
      .then((snapshot) => {
        if (active) {
          setShops(snapshot.docs.map((shopDoc) => ({
            id: shopDoc.id,
            ...shopDoc.data(),
          })));
        }
      })
      .catch((loadError) => {
        if (active) setShopsError(loadError);
      });
    return () => { active = false; };
  }, [shopsRetry, superAdmin]);

  const loadTransfers = useCallback(async (append = false) => {
    if (!canView) return;
    if (fromDate && toDate && new Date(`${fromDate}T00:00:00`) > new Date(`${toDate}T23:59:59.999`)) {
      requestId.current += 1;
      setLoading(false);
      setValidationError("The start date must be on or before the end date.");
      return;
    }

    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    setValidationError("");
    if (!append) {
      cursors.current = { all: null, from: null, to: null };
    }

    const constraints = [];
    if (fromDate) constraints.push(where("createdAt", ">=", Timestamp.fromDate(new Date(`${fromDate}T00:00:00`))));
    if (toDate) constraints.push(where("createdAt", "<=", Timestamp.fromDate(new Date(`${toDate}T23:59:59.999`))));
    const transfersCollection = collection(db, "stock_transfers");
    const ownShopId = actor?.shop?.id;

    const makeQuery = (field, shopId, cursor) => query(
      transfersCollection,
      ...(field && shopId ? [where(field, "==", shopId)] : []),
      ...constraints,
      orderBy("createdAt", "desc"),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(pageSize),
    );

    try {
      let snapshots;
      if (superAdmin && !shopFilter) {
        snapshots = [await getDocs(makeQuery(null, null, append ? cursors.current.all : null))];
      } else {
        const filterShopId = superAdmin ? shopFilter : ownShopId;
        if (!filterShopId) throw new Error("Your assigned shop could not be verified.");
        const [fromSnapshot, toSnapshot] = await Promise.all([
          getDocs(makeQuery("fromShopId", filterShopId, append ? cursors.current.from : null)),
          getDocs(makeQuery("toShopId", filterShopId, append ? cursors.current.to : null)),
        ]);
        snapshots = [fromSnapshot, toSnapshot];
      }

      if (request !== requestId.current) return;
      const lastDocument = (snapshot) => snapshot.docs[snapshot.docs.length - 1] || null;
      if (superAdmin && !shopFilter) {
        cursors.current.all = lastDocument(snapshots[0]) || cursors.current.all;
      } else {
        cursors.current.from = lastDocument(snapshots[0]) || cursors.current.from;
        cursors.current.to = lastDocument(snapshots[1]) || cursors.current.to;
      }
      const loaded = snapshots.flatMap((snapshot) => snapshot.docs.map((transferDoc) => ({
        id: transferDoc.id,
        ...transferDoc.data(),
      })));
      const unique = new Map();
      loaded.forEach((transfer) => unique.set(transfer.id, transfer));
      const page = [...unique.values()].sort((left, right) => (
        (toDate(right.createdAt)?.getTime() || 0) - (toDate(left.createdAt)?.getTime() || 0)
      ));
      setTransfers((current) => {
        const combined = append ? [...current, ...page] : page;
        return [...new Map(combined.map((transfer) => [transfer.id, transfer])).values()]
          .sort((left, right) => (
            (toDate(right.createdAt)?.getTime() || 0) - (toDate(left.createdAt)?.getTime() || 0)
          ));
      });
      setHasMore(snapshots.some((snapshot) => snapshot.size === pageSize));
    } catch (loadError) {
      if (request === requestId.current) {
        setError(loadError);
      }
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [actor?.shop?.id, canView, fromDate, shopFilter, superAdmin, toDate]);

  useEffect(() => {
    loadTransfers(false);
  }, [loadTransfers]);

  const filteredTransfers = useMemo(() => {
    const term = productFilter.trim().toLowerCase();
    if (!term) return transfers;
    return transfers.filter((transfer) => (
      String(transfer.productName || "").toLowerCase().includes(term)
      || String(transfer.productId || "").toLowerCase().includes(term)
    ));
  }, [productFilter, transfers]);
  const existingShopIds = useMemo(() => new Set(shops.map((shop) => shop.id)), [shops]);
  const activeShops = shops.filter((shop) => shop.active === true);

  if (!canView) {
    return <p className="stock-tool-message" role="alert">You do not have permission to view shop transfers.</p>;
  }

  return (
    <section className="stock-tool-page stock-transfers-page">
      <header className="stock-tool-header">
        <div>
          <p className="stock-tool-eyebrow">Inventory</p>
          <h1>Shop transfers</h1>
          <p>Every completed transfer records the source, destination, quantities and linked stock movements.</p>
        </div>
      </header>

      <section className="stock-tool-panel">
        <div className="stock-transfer-history-filters">
          <label>
            <span>Product</span>
            <input
              type="search"
              placeholder="Name or product ID"
              value={productFilter}
              onChange={(event) => setProductFilter(event.target.value)}
            />
          </label>
          {superAdmin && (
            <label>
              <span>Shop</span>
              <select value={shopFilter} onChange={(event) => setShopFilter(event.target.value)}>
                <option value="">All shops</option>
                {activeShops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
              </select>
            </label>
          )}
          <label>
            <span>From date</span>
            <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
          </label>
          <label>
            <span>To date</span>
            <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
          </label>
        </div>
        {validationError && <p className="stock-tool-message stock-tool-error" role="alert">{validationError}</p>}
        {shopsError && <RequestState error={shopsError} resource="shops for the transfer filter" onRetry={() => setShopsRetry((attempt) => attempt + 1)} />}
        <p className="stock-tool-help">Loaded {transfers.length} transfers. Each query loads up to {pageSize}; use Load more for older records.</p>

        {error || (loading && transfers.length === 0) || filteredTransfers.length === 0 ? (
          <RequestState
            loading={loading && transfers.length === 0}
            error={error}
            isEmpty={filteredTransfers.length === 0}
            resource="stock transfers"
            loadingMessage="Loading stock transfers..."
            emptyMessage={transfers.length ? "No transfers match the selected filters." : "No stock transfers have been recorded yet."}
            onRetry={() => loadTransfers(false)}
          />
        ) : (
          <div className="stock-transfer-history">
            {filteredTransfers.map((transfer) => (
              <article className="stock-transfer-record" key={transfer.id}>
                <div className="stock-transfer-record-main">
                  <strong>{transfer.productName || transfer.productId}</strong>
                  <span>
                    {transfer.quantity} units · {getShopDisplayName(transfer.fromShopId, transfer.fromShopName, existingShopIds)}
                    {" → "}
                    {getShopDisplayName(transfer.toShopId, transfer.toShopName, existingShopIds)}
                  </span>
                  <small>{formatDate(transfer.createdAt)} · By {transfer.createdByName || transfer.createdBy}</small>
                  {transfer.note && <small>Note: {transfer.note}</small>}
                </div>
                <div className="stock-transfer-record-balances">
                  <span>Source: {transfer.fromBefore} → {transfer.fromAfter}</span>
                  <span>Destination: {transfer.toBefore} → {transfer.toAfter}</span>
                </div>
              </article>
            ))}
          </div>
        )}

        {hasMore && (
          <button type="button" className="stock-tool-button" onClick={() => loadTransfers(true)} disabled={loading}>
            {loading ? "Loading…" : "Load more transfers"}
          </button>
        )}
      </section>
    </section>
  );
}

export default StockTransfers;
