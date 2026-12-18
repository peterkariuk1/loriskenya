import { useEffect, useMemo, useState } from "react";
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
import { productPath } from "../seo/seoData.js";

const formatPrice = (price) => `KSh ${Number(price || 0).toLocaleString()}`;
const PAGE_SIZE = 8;

const shuffle = (items) => {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
};

// "Special offers": every active offer of every type in one grid (see getSpecialOfferEntries).
// variant "home" adds the section heading and a View more link to /offers; "page" is the bare grid.
const SpecialOffersGrid = ({ variant = "home", emptyMessage = null }) => {
  const offers = useStorefrontOffers();
  const offersLoaded = useOffersLoaded();
  const [products, setProducts] = useState(getCachedProducts);
  const [shuffledProducts, setShuffledProducts] = useState(getCachedProducts);
  const [productsLoaded, setProductsLoaded] = useState(() => getCachedProducts().length > 0);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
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
    setShuffledProducts(shuffle(products));
  }, [products]);

  useEffect(() => {
    if (!notification) return undefined;
    const timeoutId = window.setTimeout(() => setNotification(null), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [notification]);

  const entries = useMemo(() => getSpecialOfferEntries(offers, shuffledProducts), [offers, shuffledProducts]);
  const entrySignature = entries.map((entry) => entry.key).join("|");
  const visibleEntries = entries.slice(0, visibleCount);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [entrySignature]);

  if (entries.length === 0) {
    if (emptyMessage && !(offersLoaded && productsLoaded)) return <p className="no-products category-empty">Loading offers…</p>;
    return emptyMessage ? <p className="no-products category-empty">{emptyMessage}</p> : null;
  }

  const handleAddToCart = (product, quantity = 1) => {
    addToCart(product, quantity);
    setNotification({ message: `Added ${quantity} ${quantity > 1 ? "items" : "item"} to cart`, product });
  };

  const handleShare = async (product) => {
    const url = `${window.location.origin}${productPath(product)}`;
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
      {visibleEntries.map((entry) => {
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

      {visibleCount < entries.length && (
        <div className="category-load-more special-offers-load-more">
          <button type="button" className="view-collection-button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
            Load more offers
          </button>
        </div>
      )}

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
