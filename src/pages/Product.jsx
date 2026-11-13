import { useState, useEffect, useLayoutEffect, useMemo } from "react";
import { useParams, useSearchParams, Link, useNavigate, useLocation, useNavigationType } from "react-router-dom";
import { db } from "../../firebase/firebaseConfig.js";
import { doc, getDoc } from "firebase/firestore";
import { useCart } from "../context/CartContext.jsx";
import "../styles/product.css";
import logoImage from "../assets/lorislogo.png";
import shareIcon from "../assets/share-icon.png";
import categoryIcon from "../assets/category-icon.png";
import { getStockQuantity, isProductAvailable } from "../utils/inventory";
import { getCachedProduct, getCachedProducts, getProducts, updateCachedProduct } from "../data/productStore.js";
import ProductCard from "../components/ProductCard.jsx";
import EditorialHeading from "../components/EditorialHeading.jsx";
import { recordAddToCart } from "../utils/personalizationStore.js";
import Seo from "../seo/Seo.jsx";
import {
  breadcrumbJsonLd,
  getProductAlt,
  getProductBreadcrumbs,
  getProductIdFromParam,
  getProductImageUrl,
  getProductSeo,
  getRelatedProducts,
  NOINDEX,
  productJsonLd,
  productPath,
} from "../seo/seoData.js";
import "../styles/grid.css";
import "../styles/category.css";
import WhatsAppOrderButton from "../components/WhatsAppOrderButton.jsx";
import OfferPrice from "../components/OfferPrice.jsx";
import { useStorefrontOffers } from "../data/offerStore.js";
import { computeCartTotals, getDisplayPrice } from "../offers/pricing.js";
import { formatKes } from "../offers/offerModel.js";
import OfferModal from "../components/OfferModal.jsx";
import "../styles/offerCards.css";

// Short offer line for the product page, priced by the shared module.
const describeDeal = (offer, product) => {
  const p = offer.params;
  if (offer.type === "bundle") {
    const saved = computeCartTotals([{ product, quantity: Number(p.quantity) }], [offer]).totalSaved;
    return saved > 0
      ? `Buy ${p.quantity} for ${formatKes(p.bundlePrice)}, save ${formatKes(saved)}`
      : `Mix any ${p.quantity} eligible scents for ${formatKes(p.bundlePrice)}`;
  }
  const saved = computeCartTotals([{ product, quantity: Number(p.buyQty) }], [offer]).totalSaved;
  return p.freeFrom === "any_in_offer"
    ? `Buy ${p.buyQty}, choose ${p.freeQty} free scent${p.freeQty > 1 ? "s" : ""}`
    : `Buy ${p.buyQty}, get ${p.freeQty} free${saved > 0 ? `, save ${formatKes(saved)}` : ""}`;
};

const Product = () => {
  // Use both route params (for backward compatibility) and search params
  const { id: routeId } = useParams();
  const [searchParams] = useSearchParams();
  const productId = searchParams.get("pid") || getProductIdFromParam(routeId); // Old ?pid= links, or /product/<slug>-<id>

  const navigate = useNavigate();
  const location = useLocation();
  // Category for the back button: old links carried it in the URL, new ones in history state.
  const categoryFromUrl = searchParams.get("category") || location.state?.category || null;
  const navigationType = useNavigationType();
  const { addToCart } = useCart();
  const [product, setProduct] = useState(() => productId ? getCachedProduct(productId) : null);
  const [loading, setLoading] = useState(() => !productId || !getCachedProduct(productId));
  const [error, setError] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [notification, setNotification] = useState({
    visible: false,
    message: '',
  });
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const offers = useStorefrontOffers();
  const [offerOpen, setOfferOpen] = useState(false);
  const [allProducts, setAllProducts] = useState(getCachedProducts);

  useEffect(() => {
    let active = true;
    getProducts()
      .then((products) => { if (active) setAllProducts(products); })
      .catch((err) => console.error("Error fetching related products:", err));
    return () => { active = false; };
  }, []);

  const relatedProducts = useMemo(() => getRelatedProducts(product, allProducts), [product, allProducts]);

  // Every product has one URL: send old /product/<id> and /product/?pid= links to it.
  useEffect(() => {
    if (!product || product.id !== productId) return;
    const canonicalPath = productPath(product);
    if (location.pathname === canonicalPath && !location.search) return;
    navigate(canonicalPath + location.hash, {
      replace: true,
      state: { ...location.state, category: categoryFromUrl },
    });
  }, [product, productId, location.pathname, location.search, location.hash, location.state, categoryFromUrl, navigate]);

  useLayoutEffect(() => {
    if (navigationType === "PUSH") window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [location.key, navigationType]);

  // Fetch product data
  useEffect(() => {
    const fetchProduct = async () => {
      if (!productId) {
        setError("No product ID provided");
        setLoading(false);
        return;
      }

      const cachedProduct = getCachedProduct(productId);
      if (cachedProduct) {
        setProduct(cachedProduct);
        setError(null);
        setLoading(false);
      } else {
        setProduct(null);
        setError(null);
        setLoading(true);
      }
      try {
        const productRef = doc(db, "products", productId);
        const productSnap = await getDoc(productRef);

        if (productSnap.exists()) {
          const freshProduct = { id: productSnap.id, ...productSnap.data() };
          setProduct(freshProduct);
          updateCachedProduct(freshProduct);
        } else {
          setError("Product not found");
        }
      } catch (err) {
        console.error("Error fetching product:", err);
        if (!cachedProduct) setError("Failed to load product");
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();
  }, [productId]);

  // Update quantity
  const updateQuantity = (newQty) => {
    if (newQty >= 1 && newQty <= getStockQuantity(product)) {
      setQuantity(newQty);
    }
  };

  // Add to cart
  const handleAddToCart = () => {
    if (product && isProductAvailable(product)) {
      const added = addToCart(product, quantity);
      if (!added) {
        setNotification({ visible: true, message: "This product is out of stock." });
        return;
      }

      setNotification({
        visible: true,
        message: `Added ${quantity} ${quantity > 1 ? 'items' : 'item'} to cart`,
      });

      setTimeout(() => {
        setNotification(prev => ({ ...prev, visible: false }));
      }, 3000);
    }
  };

  const handleRelatedAddToCart = (item, itemQuantity = 1) => {
    recordAddToCart(item);
    if (!addToCart(item, itemQuantity)) {
      setNotification({ visible: true, message: "This product is out of stock." });
      return;
    }
    setNotification({
      visible: true,
      message: `Added ${itemQuantity} ${itemQuantity > 1 ? 'items' : 'item'} to cart`,
    });
    setTimeout(() => {
      setNotification(prev => ({ ...prev, visible: false }));
    }, 3000);
  };

  // Share product (this one, or a related product card)
  const handleShare = async (target = product) => {
    if (!target) return;

    const productUrl = `${window.location.origin}${productPath(target)}`;
    const title = capitalizeWords(target.name);
    const text = target.description ||
      `Check out this ${target.category || ''} perfume from Loris Kenya!`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: title,
          text: text,
          url: productUrl,
        });
      } catch (error) {
        console.error('Share failed:', error);
      }
    } else {
      try {
        await navigator.clipboard.writeText(productUrl);

        setNotification({
          visible: true,
          message: 'Link copied to clipboard!',
        });

        setTimeout(() => {
          setNotification(prev => ({ ...prev, visible: false }));
        }, 3000);
      } catch (error) {
        console.error('Clipboard copy failed:', error);
        alert(`Share this link: ${productUrl}`);
      }
    }
  };

  // Helper functions
  function capitalizeWords(str) {
    if (!str) return '';
    return str
      .toString()
      .split(" ")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  }

  const formatPrice = (price) => {
    if (price === undefined || price === null) return 'KSh 0';
    return `KSh ${Number(price).toLocaleString()}`;
  };

  const getProductImage = (product) => {
    if (!product) return "https://placehold.co/300x300?text=No+Image";

    const imageUrl =
      product.image ||
      product.image_url ||
      product.img ||
      product.thumbnail ||
      product.photo;

    if (imageUrl && typeof imageUrl === 'string' && imageUrl.trim() !== '') {
      if (imageUrl.startsWith('/')) {
        return `https://pos.loriskenya.com${imageUrl}`;
      }
      return imageUrl;
    }

    return "https://placehold.co/300x300?text=No+Image";
  };

  // Update the Back button to use the category if available
  const handleBackNavigation = () => {
    if (location.state?.fromStorefront && window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate(categoryFromUrl ? `/all-products?category=${encodeURIComponent(categoryFromUrl)}` : "/all-products");
  };

  if (loading) {
    return (
      <div className="product-page loading">
        <div className="product-page-header">
          <Link to="/">
            <img src={logoImage} alt="Loris Perfume" className="logo" />
          </Link>
        </div>
        <div className="loading-container">
          <p>Loading product details...</p>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="product-page error">
        <Seo title="Product not found | Loris Kenya" robots={NOINDEX} />
        <div className="product-page-header">
          <Link to="/">
            <img src={logoImage} alt="Loris Perfume" className="logo" />
          </Link>
        </div>
        <div className="error-container">
          <h2>Oops! {error || "Something went wrong"}</h2>
          <button onClick={() => navigate('/')} className="back-button">
            Back to Products
          </button>
        </div>
      </div>
    );
  }

  const displayPrice = getDisplayPrice(product, offers).price;
  const productSeo = getProductSeo(product, displayPrice);
  const breadcrumbs = getProductBreadcrumbs(product);

  return (
    <div className="product-page">
      <Seo
        title={productSeo.title}
        description={productSeo.description}
        path={productPath(product)}
        image={getProductImageUrl(product)}
        type="product"
        jsonLd={[productJsonLd(product, displayPrice), breadcrumbJsonLd(breadcrumbs)]}
      />
      {/* Notification */}
      {notification.visible && (
        <div className="cart-notification">
          <div className="notification-content">
            <div className="notification-icon">✓</div>
            <div className="notification-message">
              <strong>{notification.message}</strong>
            </div>
            <button
              className="notification-close"
              onClick={() => setNotification(prev => ({ ...prev, visible: false }))}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Product Page Header */}
      <div className="product-page-header">
        <Link to="/">
          <img src={logoImage} alt="Loris Perfume" className="logo" />
        </Link>
      </div>

      {/* Back to Products */}
      <div className="back-to-products">
        <button onClick={handleBackNavigation} className="back-link">
          {"<"} Back to {categoryFromUrl ? `${categoryFromUrl} Products` : 'Products'}
        </button>
        <nav className="category-breadcrumb" aria-label="Breadcrumb">
          <ol>
            {breadcrumbs.map((item, index) => (
              index === breadcrumbs.length - 1
                ? <li key={item.path} aria-current="page">{item.name}</li>
                : <li key={item.path}><Link to={item.path}>{item.name}</Link></li>
            ))}
          </ol>
        </nav>
      </div>

      <div className="product-page-container">
        {/* Left: Product Image */}
        <div className="product-page-image">
          <img
            src={getProductImage(product)}
            alt={getProductAlt(product)}
            width="320"
            height="320"
            loading="eager"
            fetchPriority="high"
            decoding="async"
            onError={(e) => {
              e.target.onerror = null;
              e.target.src = "https://placehold.co/300x300?text=No+Image";
            }}
          />
        </div>

        {/* Right: Product Details */}
        <div className="product-page-details">
          <h1 className="product-page-name">{capitalizeWords(product.name)}</h1>

          <div className="product-page-category">
            <img src={categoryIcon} alt="Category" />
            <span>{product.category || 'Uncategorized'}</span>
            {product["sub-category"] && <span> - {product["sub-category"]}</span>}
          </div>

          <div className="product-page-price">
            <OfferPrice display={getDisplayPrice(product, offers)} formatPrice={formatPrice} />
          </div>
          {(() => {
            const deal = getDisplayPrice(product, offers).offer;
            if (!deal || deal.type === "price_cut" || !isProductAvailable(product)) return null;
            return (
              <div className="product-offer-box">
                <span className="offer-card-label">{deal.name}</span>
                <strong>{describeDeal(deal, product)}</strong>
                <button type="button" className="add-to-cart-btn" onClick={() => setOfferOpen(true)}>
                  {deal.type === "bundle" ? "Build your bundle" : deal.params.freeFrom === "any_in_offer" ? "Choose your free item" : "Claim offer"}
                </button>
                {offerOpen && <OfferModal offer={deal} initialProductId={product.id} onClose={() => setOfferOpen(false)} />}
              </div>
            );
          })()}
          <p className={`product-stock-status ${isProductAvailable(product) ? "in-stock" : "out-of-stock"}`}>
            {isProductAvailable(product) ? "In stock" : "Out of stock"}
          </p>

          {product.description && (
            <div className="product-page-description">
              <h3>Description</h3>
              <p className={isDescriptionExpanded ? "expanded" : ""}>
                {product.description}
              </p>
              {product.description.length > 220 && (
                <button
                  type="button"
                  className="description-toggle"
                  onClick={() => setIsDescriptionExpanded((expanded) => !expanded)}
                >
                  {isDescriptionExpanded ? "Read Less" : "Read More"}
                </button>
              )}
            </div>
          )}

          <div className="product-page-actions">
            <div className="product-page-quantity">
              <span>Quantity:</span>
              <div className="quantity-controls">
                <button onClick={() => updateQuantity(quantity - 1)} disabled={quantity <= 1}>-</button>
                <span>{quantity}</span>
                <button onClick={() => updateQuantity(quantity + 1)} disabled={quantity >= getStockQuantity(product)}>+</button>
              </div>
            </div>

            <button className="add-to-cart-btn" onClick={handleAddToCart} disabled={!isProductAvailable(product)}>
              {isProductAvailable(product) ? "Add to Cart" : "Out of Stock"}
            </button>

            <WhatsAppOrderButton product={product} quantity={quantity} className="add-to-cart-btn" />

            <button className="product-share-btn" onClick={() => handleShare()}>
              <img src={shareIcon} alt="Share" />
              Share
            </button>
          </div>

          {product.sku_leave_blank_to_auto_generate_sku && (
            <div className="product-page-sku">
              SKU: {product.sku_leave_blank_to_auto_generate_sku}
            </div>
          )}
        </div>
      </div>

      {relatedProducts.length > 0 && (
        <section className="product-related" aria-label="You may also like">
          <div className="product-related-heading">
            <EditorialHeading className="section-title">You may also like</EditorialHeading>
          </div>
          <div className="grid-container">
            {relatedProducts.map((item) => (
              <ProductCard
                key={item.id}
                product={item}
                formatPrice={formatPrice}
                onAddToCart={handleRelatedAddToCart}
                onShare={handleShare}
              />
            ))}
          </div>
          <p className="product-related-more">
            <Link to={breadcrumbs[1].path}>Shop all {breadcrumbs[1].name}</Link>
          </p>
        </section>
      )}
    </div>
  );
};

export default Product;
