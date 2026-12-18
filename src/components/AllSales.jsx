import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { FiMessageCircle, FiRefreshCw } from "react-icons/fi";
import { db } from "../../firebase/firebaseConfig";
import { isSuperAdmin } from "../utils/adminAccess.js";
import { getShopDisplayName } from "../utils/shopLabels.js";
import RequestState from "./RequestState.js";
import { toWhatsAppPhone } from "../utils/phone";
import { formatReceiptItems, getReceiptGreeting, getReceiptOfferLine, getSaleDiscountAmount } from "../utils/receipt.js";
import { REVIEW_URL } from "../utils/reviewConfig.js";
import { shouldIncludeReviewLink } from "../utils/reviewLink.js";
import "../styles/sales.css";

const formatPrice = (value) => `KSh ${Number(value || 0).toLocaleString()}`;

const formatDate = (value) => {
  if (!value) return "—";
  const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
};

const toSaleDate = (value) => {
  if (!value) return null;
  const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const dateKey = (value) => {
  const date = toSaleDate(value);
  if (!date) return "";
  const parts = new Intl.DateTimeFormat("en-KE", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};

const createMessage = (sale, includeReviewLink = false) => {
  const items = formatReceiptItems(sale);
  const discount = getSaleDiscountAmount(sale);
  const discountLine = `${getReceiptOfferLine(sale)}${discount > 0 ? `\nDiscount: ${formatPrice(discount)}` : ""}`;
  const reviewLine = includeReviewLink
    ? `\n\nEnjoyed shopping with us? Rate us here: ${REVIEW_URL}`
    : "";
  return `${getReceiptGreeting(sale.customerName)} thank you for shopping with Loris Kenya! Your receipt ${sale.receiptNumber} is ready.\n\nItems: ${items}${discountLine}\nTotal: ${formatPrice(sale.total)}${reviewLine}`;
};

function AllSales({ actor }) {
  const [sales, setSales] = useState([]);
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [productSearch, setProductSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [shopFilter, setShopFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [todayOnly, setTodayOnly] = useState(false);
  const [selectedSale, setSelectedSale] = useState(null);
  const superAdmin = isSuperAdmin(actor?.profile);

  const shopOptions = useMemo(() => [...new Map(
    [
      ...shops.map((shop) => [shop.id, shop.name || shop.id]),
      ...sales.filter((sale) => sale.shopId).map((sale) => [sale.shopId, sale.shopDisplayName || sale.shopName || sale.shopId]),
    ],
  )].map(([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name)), [sales, shops]);

  const filteredSales = useMemo(() => {
    const search = productSearch.trim().toLowerCase();
    const today = dateKey(new Date());
    return sales.filter((sale) => {
      if (paymentFilter !== "all" && String(sale.paymentMethod || "").toLowerCase() !== paymentFilter) return false;
      if (superAdmin && shopFilter !== "all" && sale.shopId !== shopFilter) return false;
      const salePrice = Number(sale.total) || 0;
      if (minPrice !== "" && salePrice < Number(minPrice)) return false;
      if (maxPrice !== "" && salePrice > Number(maxPrice)) return false;
      const saleDate = dateKey(sale.createdAt);
      if (todayOnly && saleDate !== today) return false;
      if (dateFrom && (!saleDate || saleDate < dateFrom)) return false;
      if (dateTo && (!saleDate || saleDate > dateTo)) return false;
      if (search && !(sale.items || []).some((item) => String(item.name || "").toLowerCase().includes(search))) return false;
      return true;
    });
  }, [dateFrom, dateTo, maxPrice, minPrice, paymentFilter, productSearch, sales, shopFilter, superAdmin, todayOnly]);

  const loadSales = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const shopId = actor?.shop?.id;
      if (!superAdmin && !shopId) throw new Error("Your assigned shop could not be verified.");
      const salesQuery = query(
        collection(db, "orders"),
        ...(!superAdmin ? [where("shopId", "==", shopId), where("orderMethod", "==", "pos"), orderBy("createdAt", "desc")] : [where("orderMethod", "==", "pos")]),
      );
      const [snapshot, shopsSnapshot] = await Promise.all([
        getDocs(salesQuery),
        superAdmin ? getDocs(collection(db, "shops")) : Promise.resolve(null),
      ]);
      const loadedShops = (shopsSnapshot?.docs || []).map((shop) => ({ id: shop.id, ...shop.data() }));
      setShops(loadedShops);
      const existingShopIds = new Set(loadedShops.map((shop) => shop.id));
      const saleDocuments = [...snapshot.docs];
      if (superAdmin) {
        saleDocuments.sort((left, right) => {
          const leftTime = left.data().createdAt?.toMillis?.() || 0;
          const rightTime = right.data().createdAt?.toMillis?.() || 0;
          return rightTime - leftTime || right.id.localeCompare(left.id);
        });
      }
      console.info("[AllSales] query succeeded", {
        collection: "orders",
        filters: superAdmin ? { orderMethod: "pos" } : { shopId, orderMethod: "pos" },
        orderBy: superAdmin ? "client-side createdAt desc" : { field: "createdAt", direction: "desc" },
        resultCount: saleDocuments.length,
      });
      setSales(saleDocuments.map((sale) => {
        const data = sale.data();
        return {
          id: sale.id,
          ...data,
          shopDisplayName: superAdmin
            ? getShopDisplayName(data.shopId, data.shopName, existingShopIds)
            : data.shopName || "",
        };
      }));
    } catch (loadError) {
      console.error("[AllSales] query failed", {
        collection: "orders",
        filters: superAdmin ? { orderMethod: "pos" } : { shopId: actor?.shop?.id || null, orderMethod: "pos" },
        orderBy: superAdmin ? "client-side createdAt desc" : { field: "createdAt", direction: "desc" },
        code: loadError?.code || "unknown-error",
        message: loadError?.message || String(loadError),
        indexUrl: loadError?.message?.match(/https:\/\/console\.firebase\.google\.com\/[^\s)]+/)?.[0] || null,
        error: loadError,
      });
      setError(loadError);
    } finally {
      setLoading(false);
    }
  }, [actor?.shop?.id, superAdmin]);

  useEffect(() => {
    loadSales();
  }, [loadSales]);

  useEffect(() => {
    if (!selectedSale) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setSelectedSale(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedSale]);

  const openWhatsApp = async (sale) => {
    if (!sale.customerPhone) return;
    const whatsappPhone = toWhatsAppPhone(sale.customerPhone);
    if (!whatsappPhone) return;
    const includeReviewLink = await shouldIncludeReviewLink(sale);
    if (includeReviewLink) {
      setSales((current) => current.map((item) => (
        item.id === sale.id ? { ...item, reviewLinkIncluded: true } : item
      )));
    }
    window.open(`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(createMessage(sale, includeReviewLink))}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="sales-page">
      <div className="sales-header">
        <div><h2>All Sales</h2><p>Review completed point-of-sale transactions and receipts.</p></div>
        <button type="button" className="sales-refresh-button" onClick={loadSales}><FiRefreshCw /> Refresh</button>
      </div>
      {error || loading || sales.length === 0 ? (
        <RequestState
          loading={loading}
          error={error}
          isEmpty={sales.length === 0}
          resource="sales history"
          loadingMessage="Loading sales..."
          emptyMessage={`No sales yet${actor?.shop?.name ? ` for ${actor.shop.name}` : ""}.`}
          onRetry={loadSales}
        />
      ) : (
        <>
          <div className="all-sales-filters">
            <input aria-label="Search sales by product" type="search" placeholder="Search by product" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} />
            <select aria-label="Filter by payment method" value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)}>
              <option value="all">All payment methods</option>
              <option value="cash">Cash</option>
              <option value="mpesa">M-Pesa</option>
              <option value="card">Card</option>
            </select>
            <input aria-label="Minimum sale price" type="number" min="0" inputMode="numeric" placeholder="Min price" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} />
            <input aria-label="Maximum sale price" type="number" min="0" inputMode="numeric" placeholder="Max price" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
            {superAdmin && (
              <select aria-label="Filter by shop" value={shopFilter} onChange={(event) => setShopFilter(event.target.value)}>
                <option value="all">All shops</option>
                {shopOptions.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
              </select>
            )}
            <label className="all-sales-date-filter"><span>From</span><input aria-label="Start date" type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setTodayOnly(false); }} /></label>
            <label className="all-sales-date-filter"><span>To</span><input aria-label="End date" type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setTodayOnly(false); }} /></label>
            <button type="button" className={`all-sales-today ${todayOnly ? "active" : ""}`} aria-pressed={todayOnly} onClick={() => { setTodayOnly((current) => !current); setDateFrom(""); setDateTo(""); }}>Today</button>
          </div>
          <p className="all-sales-result-count" aria-live="polite">Showing {filteredSales.length} of {sales.length} sales</p>
          {filteredSales.length === 0 ? <p className="all-sales-no-results">No sales match these filters.</p> : null}
          {filteredSales.length > 0 && <div className="sales-history-table">
          <table>
            <thead><tr><th>Receipt</th><th>Date</th><th>Shop</th><th>Customer</th><th>Payment</th><th>Products</th><th>Total price</th><th>Receipt</th></tr></thead>
            <tbody>{filteredSales.map((sale) => <tr key={sale.id} className="all-sales-row" tabIndex={0} aria-label={`View sale ${sale.receiptNumber || sale.id}`} title="Click to view sale details" onClick={() => setSelectedSale(sale)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedSale(sale); } }}>
              <td>{sale.receiptNumber}</td>
              <td>{formatDate(sale.createdAt)}</td>
              <td>{sale.shopDisplayName || "—"}</td>
              <td>{sale.customerName || "Walk-in"}<small>{sale.customerPhone || ""}</small></td>
              <td>{String(sale.paymentMethod || "—").toUpperCase()}</td>
              <td>{(sale.items || []).length}</td>
              <td>{formatPrice(sale.total)}</td>
              <td>{sale.customerPhone ? <button type="button" className="receipt-action" onClick={(event) => { event.stopPropagation(); openWhatsApp(sale); }}><FiMessageCircle /> WhatsApp</button> : "No phone"}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        </>
      )}
      {selectedSale && (
        <div className="all-sale-modal-backdrop" onClick={() => setSelectedSale(null)}>
          <section className="all-sale-modal" role="dialog" aria-modal="true" aria-labelledby="all-sale-modal-title" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="all-sale-modal-close" aria-label="Close sale details" onClick={() => setSelectedSale(null)}>Close</button>
            <h3 id="all-sale-modal-title">Sale {selectedSale.receiptNumber || selectedSale.id}</h3>
            <div className="all-sale-summary">
              <span>{formatDate(selectedSale.createdAt)}</span>
              <span>{selectedSale.shopDisplayName || "N/A"}</span>
              <span>{selectedSale.customerName || "Walk-in"}</span>
              <span>{String(selectedSale.paymentMethod || "N/A").toUpperCase()}</span>
            </div>
            <div className="all-sale-items-table">
              <table>
                <thead><tr><th>Product</th><th>Price</th><th>Qty</th><th>Line total</th></tr></thead>
                <tbody>{(selectedSale.items || []).map((item, index) => {
                  const unitPrice = Number(item.appliedPrice ?? item.price) || 0;
                  const lineTotal = Number(item.lineTotal ?? unitPrice * Number(item.quantity || 0));
                  return <tr key={`${item.id || item.name}-${index}`}>
                    <td>{item.name || "Product"}{item.isFree && <small className="all-sale-free-tag">Free item</small>}{item.offerName && <small>{item.offerName}</small>}</td>
                    <td>{formatPrice(unitPrice)}</td>
                    <td>{Number(item.quantity) || 0}</td>
                    <td>{formatPrice(lineTotal)}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <div className="all-sale-totals">
              {Number(selectedSale.regularSubtotal) > 0 && <div><span>Regular price</span><span>{formatPrice(selectedSale.regularSubtotal)}</span></div>}
              {Number(selectedSale.offerSavings) > 0 && <div><span>Offer savings</span><span>-{formatPrice(selectedSale.offerSavings)}</span></div>}
              {Number(selectedSale.discount) > 0 && <div><span>Discount</span><span>-{formatPrice(selectedSale.discount)}</span></div>}
              <div className="all-sale-grand-total"><strong>Total paid</strong><strong>{formatPrice(selectedSale.total)}</strong></div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default AllSales;
