import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { motion as Motion, useReducedMotion } from "motion/react";
import categoryIcon from "../assets/category-icon.png";
import shareIcon from "../assets/share-icon.png";
import { saveStorefrontEntry } from "../hooks/useStorefrontScrollRestoration";
import { getStockQuantity, isProductAvailable } from "../utils/inventory";
import { recordClick } from "../utils/personalizationStore.js";
import WhatsAppOrderButton from "./WhatsAppOrderButton.jsx";
import OfferPrice from "./OfferPrice.jsx";
import { useStorefrontOffers } from "../data/offerStore.js";
import { getDisplayPrice } from "../offers/pricing.js";
import { describeOffer } from "../offers/offerModel.js";
import { getProductAlt, productPath } from "../seo/seoData.js";

const capitalizeWords = (value) => {
  if (!value) return "";
  return value
    .toString()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
};

const getProductImage = (product) => {
  const imageUrl =
    product.image ||
    product.image_url ||
    product.img ||
    product.thumbnail ||
    product.photo;

  if (imageUrl && typeof imageUrl === "string" && imageUrl.trim() !== "") {
    return imageUrl.startsWith("/")
      ? `https://pos.loriskenya.com${imageUrl}`
      : imageUrl;
  }

  return "https://placehold.co/300x300?text=No+Image";
};

// `priority` marks the first visible card: its image loads eagerly with high priority.
const ProductCard = ({ product, formatPrice, onAddToCart, onShare, priority = false }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const [quantity, setQuantity] = useState(1);
  const isAvailable = isProductAvailable(product);
  const maxQuantity = getStockQuantity(product);
  const offers = useStorefrontOffers();
  const display = getDisplayPrice(product, offers);
  const productUrl = productPath(product);

  const openDetails = () => {
    recordClick(product);
    saveStorefrontEntry(location.key);
    navigate(productUrl, { state: { fromStorefront: true, category: product.category || "Uncategorized" } });
  };

  // The name is a real link for crawlers and "open in new tab"; a plain click is
  // left to the card so it behaves exactly as before.
  const handleNameLinkClick = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      event.stopPropagation();
      return;
    }
    event.preventDefault();
  };

  const handleCardKeyDown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openDetails();
    }
  };

  const stopCardNavigation = (event) => event.stopPropagation();

  const updateQuantity = (nextQuantity) => {
    if (nextQuantity >= 1 && nextQuantity <= maxQuantity) {
      setQuantity(nextQuantity);
    }
  };

  const handleAddToCart = () => {
    if (isAvailable) {
      onAddToCart(product, quantity);
    }
  };

  return (
    <article
      className="grid-item product-card"
      onClick={openDetails}
      onKeyDown={handleCardKeyDown}
      tabIndex={0}
      role="link"
      aria-label={`View details for ${capitalizeWords(product.name)}`}
    >
      <div className="product-card-image-wrap">
        {product.isBestSeller && (
          <span className="bestseller-pill">
            <span className="bestseller-pill-star" aria-hidden="true">★</span>
            Best seller
          </span>
        )}
        <Motion.img
          src={getProductImage(product)}
          alt={getProductAlt(product)}
          className="grid-image"
          width="300"
          height="300"
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          initial={
            prefersReducedMotion ? false : { opacity: 0, y: 8 }
          }
          whileInView={
            prefersReducedMotion ? undefined : { opacity: 1, y: 0 }
          }
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src =
              "https://placehold.co/300x300?text=No+Image";
          }}
        />
        {!isAvailable && (
          <div className="out-of-stock-overlay">
            <span>Out of Stock</span>
          </div>
        )}
      </div>

      <div className="product-card-content">
        <div className="product-card-price-row">
          <p className="grid-item-price"><OfferPrice display={display} formatPrice={formatPrice} /></p>
          {display.offer && display.offer.type !== "price_cut" && (
            <span className="offer-deal-tag">{describeOffer(display.offer)}</span>
          )}
          {product.discount && !display.offer && (
            <span className="product-discount-badge">{product.discount}% off</span>
          )}
        </div>
        <h3 className="grid-name" title={product.name || ""}>
          <Link to={productUrl} className="product-card-link" tabIndex={-1} onClick={handleNameLinkClick}>
            {capitalizeWords(product.name)}
          </Link>
        </h3>
        <p className="category-name">
          <img src={categoryIcon} alt="" aria-hidden="true" />
          {product.category || "Uncategorized"}
        </p>

        {product.quantities && product.quantities.length > 0 && (
          <div className="grid-item-quantities">
            {product.quantities.map((itemQuantity, index) => (
              <span key={index} className="quantity-chip">
                {itemQuantity}
              </span>
            ))}
          </div>
        )}

        <div
          className="product-card-controls"
          onClick={stopCardNavigation}
          onKeyDown={stopCardNavigation}
        >
          <div className="product-card-control-row">
            <div className="card-quantity-controls" aria-label="Select quantity">
              <button
                type="button"
                onClick={() => updateQuantity(quantity - 1)}
                disabled={!isAvailable || quantity <= 1}
                aria-label="Decrease quantity"
              >
                −
              </button>
              <span aria-live="polite">{quantity}</span>
              <button
                type="button"
                onClick={() => updateQuantity(quantity + 1)}
                disabled={!isAvailable || quantity >= maxQuantity}
                aria-label="Increase quantity"
              >
                +
              </button>
            </div>
            <button
              type="button"
              className="card-share-button"
              onClick={() => onShare(product)}
              aria-label={`Share ${capitalizeWords(product.name)}`}
              title="Share product"
            >
              <img src={shareIcon} alt="" aria-hidden="true" />
            </button>
          </div>
          <div className="card-cart-row">
            <Motion.button
              type="button"
              className="card-add-to-cart"
              onClick={handleAddToCart}
              disabled={!isAvailable}
              whileHover={prefersReducedMotion ? undefined : { scale: 1.015 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
            >
              {isAvailable ? "Add to Cart" : "Out of Stock"}
            </Motion.button>
            <WhatsAppOrderButton product={product} quantity={quantity} className="card-whatsapp-icon" label="" />
          </div>
        </div>
      </div>
    </article>
  );
};

export default ProductCard;
