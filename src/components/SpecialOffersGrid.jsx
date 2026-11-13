import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useCart } from "../context/CartContext.jsx";
import { getCachedProducts, getProducts } from "../data/productStore.js";
import { useOffersLoaded, useStorefrontOffers } from "../data/offerStore.js";
import { getSpecialOfferEntries } from "../offers/offerShowcase.js";
import EditorialHeading from "./EditorialHeading";
import ProductCard from "./ProductCard";
import { BundleOfferCard, GiftOfferCard } from "./OfferCards.jsx";
import OfferModal from "./OfferModal.jsx";
import "../styles/grid.css";
import "../styles/offerCards.css";

const formatPrice = (price) => `KSh ${Number(price || 0).toLocaleString()}`;

// "Special offers": every active offer of every type in one grid (see getSpecialOfferEntries).
// variant "home" adds the section heading and a View more link to /offers; "page" is the bare grid.
const SpecialOffersGrid = ({ variant = "home", emptyMessage = null }) => {
  const offers = useStorefrontOffers();
  const offersLoaded = useOffersLoaded();
  const [products, setProducts] = useState(getCachedProducts);
  const [productsLoaded, setProductsLoaded] = useState(() => getCachedProducts().length > 0);
  const [openOffer, setOpenOffer] = useState(null);
  const [notification, setNotification] = useState(null);
  const { addToCart } = useCart();

  useEffect(() => {
    let active = true;
    getProducts()
      .then((all) => { if (active) setProducts(all); })
      .catch((error) => console.error("Error loading special offers:", error))
      .finally(() => { if (active) setProductsLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!notification) return undefined;
    const timeoutId = window.setTimeout(() => setNotification(null), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [notification]);

  const entries = getSpecialOfferEntries(offers, products);

  if (entries.length === 0) {
    if (emptyMessage && !(offersLoaded && productsLoaded)) return <p className="no-products category-empty">Loading offers…</p>;
    return emptyMessage ? <p className="no-products category-empty">{emptyMessage}</p> : null;
  }

  const handleAddToCart = (product, quantity = 1) => {
    addToCart(product, quantity);
    setNotification({ message: `Added ${quantity} ${quantity > 1 ? "items" : "item"} to cart`, product });
  };

  const handleShare = async (product) => {
    const url = `${window.location.origin}/product/?category=${encodeURIComponent(product.category || "Uncategorized")}&pid=${product.id}`;
    try {
      if (navigator.share) await navigator.share({ title: product.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setNotification({ message: "Link copied to clipboard!", product });
      }
    } catch (error) {
      if (error?.name !== "AbortError") console.error("Share failed:", error);
    }
  };

  const grid = (
    <div className="special-offers-grid">
      {entries.map((entry) => {
        if (entry.kind === "product") {
          return (
            <ProductCard key={entry.key} product={entry.product} formatPrice={formatPrice} onAddToCart={handleAddToCart} onShare={handleShare} />
          );
        }
        const Card = entry.kind === "bundle" ? BundleOfferCard : GiftOfferCard;
        return <Card key={entry.key} offer={entry.offer} showcase={entry.showcase} onOpen={() => setOpenOffer(entry.offer)} />;
      })}
    </div>
  );

  return (
    <section
      className={variant === "home" ? "paginated-grid-section special-offers-section" : "special-offers-section"}
      id={variant === "home" ? "special-offers" : undefined}
    >
      {variant === "home" && (
        <>
          <EditorialHeading as="p" className="generic-text">Treat yourself</EditorialHeading>
          <h2 className="title-mini-grid">Special Offers</h2>
        </>
      )}

      {grid}

      {variant === "home" && (
        <div className="grid-view-more">
          <Link to="/offers" className="view-collection-button special-offers-view-more">View more</Link>
        </div>
      )}

      {notification && (
        <div className="cart-notification">
          <div className="notification-content">
            <div className="notification-icon">✓</div>
            <div className="notification-message">
              <strong>{notification.message}</strong>
              <span className="product-name">{notification.product.name}</span>
            </div>
            <button className="notification-close" onClick={() => setNotification(null)}>×</button>
          </div>
        </div>
      )}

      {openOffer && <OfferModal offer={openOffer} onClose={() => setOpenOffer(null)} />}
    </section>
  );
};

export default SpecialOffersGrid;
