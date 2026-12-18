import { useCallback, useEffect, useState } from "react";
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const superAdmin = isSuperAdmin(actor?.profile);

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
      const existingShopIds = new Set((shopsSnapshot?.docs || []).map((shop) => shop.id));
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
        <div className="sales-history-table">
          <table>
            <thead><tr><th>Receipt</th><th>Date</th><th>Shop</th><th>Customer</th><th>Payment</th><th>Total</th><th>Receipt</th></tr></thead>
            <tbody>{sales.map((sale) => <tr key={sale.id}>
              <td>{sale.receiptNumber}</td>
              <td>{formatDate(sale.createdAt)}</td>
              <td>{sale.shopDisplayName || "—"}</td>
              <td>{sale.customerName || "Walk-in"}<small>{sale.customerPhone || ""}</small></td>
              <td>{String(sale.paymentMethod || "—").toUpperCase()}</td>
              <td>{formatPrice(sale.total)}</td>
              <td>{sale.customerPhone ? <button type="button" className="receipt-action" onClick={() => openWhatsApp(sale)}><FiMessageCircle /> WhatsApp</button> : "No phone"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default AllSales;
