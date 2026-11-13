import { useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { FaWhatsapp } from "react-icons/fa";
import { db } from "../../firebase/firebaseConfig.js";
import { getStockQuantity, isProductAvailable } from "../utils/inventory";
import {
  buildWhatsAppOrderMessage,
  createWhatsAppOrderId,
  getWhatsAppOrderUrl,
} from "../utils/whatsappOrder.js";
import { useStorefrontOffers } from "../data/offerStore.js";
import { computeCartTotals } from "../offers/pricing.js";
import "../styles/whatsappOrder.css";

const getProductUrl = (product) => (
  `${window.location.origin}/product/?category=${encodeURIComponent(product.category || "Uncategorized")}&pid=${product.id}`
);

const getSize = (product) => (
  Array.isArray(product.quantities) ? product.quantities.filter(Boolean).join(" / ") : ""
);

// Opens a WhatsApp order for this one product, exactly like the checkout button
// (same stock check, number and message), without touching the cart.
const WhatsAppOrderButton = ({ product, quantity = 1, className = "", label = "Order on WhatsApp" }) => {
  const [busy, setBusy] = useState(false);
  const available = isProductAvailable(product);
  const offers = useStorefrontOffers();

  const handleClick = async (event) => {
    event.stopPropagation();
    if (busy || !available) return;
    setBusy(true);
    try {
      const snapshot = await getDoc(doc(db, "products", product.id));
      if (!snapshot.exists() || !isProductAvailable(snapshot.data()) || getStockQuantity(snapshot.data()) < quantity) {
        alert("Sorry, that's more than we currently have available.");
        return;
      }
      const pricing = computeCartTotals([{ product, quantity, size: getSize(product) }], offers);
      const message = buildWhatsAppOrderMessage(
        createWhatsAppOrderId(),
        pricing.lines,
        pricing.total,
        getProductUrl(product)
      );
      window.open(getWhatsAppOrderUrl(message), "_blank");
    } catch (error) {
      console.error("Unable to start WhatsApp order:", error);
      alert("We couldn't open WhatsApp right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={`whatsapp-order-btn ${className}`.trim()}
      onClick={handleClick}
      disabled={!available || busy}
      aria-label={`Order ${product.name || "this product"} on WhatsApp`}
      aria-busy={busy}
    >
      <FaWhatsapp aria-hidden="true" />
      {label && <span>{busy ? "Opening..." : label}</span>}
    </button>
  );
};

export default WhatsAppOrderButton;
