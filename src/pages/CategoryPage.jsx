import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import Seo from "../seo/Seo.jsx";
import { breadcrumbJsonLd, getCategoryBreadcrumbs, productPath } from "../seo/seoData.js";
import { FiSliders } from "react-icons/fi";
import Header from "../components/Header.jsx";
import Footer from "../components/Footer.jsx";
import ProductCard from "../components/ProductCard.jsx";
import FilterDrawer from "../components/FilterDrawer.jsx";
import { useCart } from "../context/CartContext.jsx";
import { getCachedProducts, getProducts } from "../data/productStore.js";
import {
  getStorefrontGridState,
  useStorefrontGridState,
  useStorefrontScrollRestoration,
} from "../hooks/useStorefrontScrollRestoration.js";
import { rankProducts } from "../utils/personalizationRanking.js";
import { recordAddToCart } from "../utils/personalizationStore.js";
import {
  clampPriceRange,
  filterProducts,
  getCategoryRedirect,
  getCategoryOptions,
  getGenderOptions,
  getPriceBounds,
  getStorefrontCategory,
  normalizeValue,
  productMatchesCategory,
} from "../utils/storefrontCategories.js";
import "../styles/grid.css";
import "../styles/category.css";

const PAGE_SIZE = 24;

const formatPrice = (price) => `KSh ${Number(price || 0).toLocaleString()}`;

// `config` overrides the built-in category (used by offer pages); keep it stable (memoised).
const CategoryPage = ({ slug, config: configOverride }) => {
  const config = configOverride || getStorefrontCategory(slug);
  const location = useLocation();
  const navigationType = useNavigationType();
  const [searchParams] = useSearchParams();
  useStorefrontScrollRestoration(location, navigationType);

  const gridId = `category-${slug}`;
  const [savedState] = useState(() => getStorefrontGridState(location.key, gridId));
  const [products, setProducts] = useState(getCachedProducts);
  const [loading, setLoading] = useState(() => getCachedProducts().length === 0);
  const [priceRange, setPriceRange] = useState(savedState.priceRange || null);
  // Product pages link back with ?category=, which preselects that category.
  const [selectedCategories, setSelectedCategories] = useState(() => (
    savedState.categories || (searchParams.get("category") ? [normalizeValue(searchParams.get("category"))] : [])
  ));
  const [selectedGenders, setSelectedGenders] = useState(savedState.genders || []);
  const [visibleCount, setVisibleCount] = useState(savedState.visibleCount || PAGE_SIZE);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notification, setNotification] = useState(null);
  const { addToCart } = useCart();

  useStorefrontGridState(location.key, gridId, {
    priceRange,
    categories: selectedCategories,
    genders: selectedGenders,
    visibleCount,
  });

  useEffect(() => {
    let active = true;
    getProducts()
      .then((allProducts) => { if (active) setProducts(allProducts); })
      .catch((error) => console.error("Error fetching products:", error))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!notification) return undefined;
    const timeoutId = window.setTimeout(() => setNotification(null), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [notification]);

  const pageProducts = useMemo(
    () => rankProducts(products.filter((product) => productMatchesCategory(product, config))),
    [products, config]
  );
  const bounds = useMemo(() => getPriceBounds(pageProducts), [pageProducts]);
  const range = useMemo(() => clampPriceRange(priceRange, bounds), [priceRange, bounds]);
  const categoryOptions = useMemo(
    () => getCategoryOptions(pageProducts, range, selectedGenders),
    [pageProducts, range, selectedGenders]
  );
  const genderOptions = useMemo(
    () => (config.genderFilter ? getGenderOptions(pageProducts, range, selectedCategories) : undefined),
    [config, pageProducts, range, selectedCategories]
  );
  const filteredProducts = useMemo(
    () => filterProducts(pageProducts, { range, categories: selectedCategories, genders: selectedGenders }),
    [pageProducts, range, selectedCategories, selectedGenders]
  );
  const visibleProducts = filteredProducts.slice(0, visibleCount);
  const hasActiveFilters = Boolean(priceRange) || selectedCategories.length > 0 || selectedGenders.length > 0;

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const handleRangeChange = (next) => {
    const clamped = clampPriceRange(next, bounds);
    setPriceRange(clamped.min === bounds.min && clamped.max === bounds.max ? null : clamped);
  };

  const toggleIn = (setSelected) => (key) => {
    setSelected((current) => (
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    ));
  };
  const toggleCategory = toggleIn(setSelectedCategories);
  const toggleGender = toggleIn(setSelectedGenders);

  const clearFilters = () => {
    setPriceRange(null);
    setSelectedCategories([]);
    setSelectedGenders([]);
  };

  const handleAddToCart = (product, quantity = 1) => {
    recordAddToCart(product);
    addToCart(product, quantity);
    setNotification({ message: `Added ${quantity} ${quantity > 1 ? "items" : "item"} to cart`, product });
  };

  const handleShare = async (product) => {
    const url = `${window.location.origin}${productPath(product)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.name, text: product.description || `Check out this ${product.category || ""} from Loris Kenya!`, url });
        setNotification({ message: "Product shared successfully!", product });
      } else {
        await navigator.clipboard.writeText(url);
        setNotification({ message: "Link copied to clipboard!", product });
      }
    } catch (error) {
      if (error?.name !== "AbortError") console.error("Share failed:", error);
    }
  };

  // Old "/all-products?category=Men" style links now have their own page.
  const legacyRedirect = slug === "all-products" && !configOverride
    ? getCategoryRedirect(searchParams.get("category"))
    : null;
  if (legacyRedirect) return <Navigate to={legacyRedirect} replace />;

  // Filters live in component state, never the URL; the canonical is always the unfiltered page.
  const breadcrumbs = getCategoryBreadcrumbs(config);

  return (
    <>
      <Seo
        title={config.seoTitle || `${config.title} | Loris Kenya`}
        description={config.seoDescription || [config.title, config.subtitle].filter(Boolean).join(": ") + " at Loris Kenya."}
        path={`/${slug}`}
        jsonLd={[breadcrumbJsonLd(breadcrumbs)]}
      />
      <Header />

      <section className="category-hero">
        <h1>{config.title}</h1>
        {config.subtitle && <p className="category-hero-sub">{config.subtitle}</p>}
      </section>

      <main id="grid-section" className="category-page">
        <nav className="category-breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li><Link to="/">Home</Link></li>
            <li aria-current="page">{config.label}</li>
          </ol>
        </nav>

        <div className="category-toolbar">
          <button
            type="button"
            className="category-filter-button"
            onClick={() => setDrawerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            disabled={loading}
          >
            <FiSliders aria-hidden="true" />
            FILTER
            {hasActiveFilters && <span className="category-filter-dot" aria-label="Filters active" />}
          </button>
          <p className="category-count" aria-live="polite">
            {loading ? "" : `${filteredProducts.length} ${filteredProducts.length === 1 ? "PRODUCT" : "PRODUCTS"}`}
          </p>
        </div>

        {loading ? (
          <div className="skeleton-grid">
            {Array.from({ length: 12 }).map((_, index) => (
              <div className="skeleton-card" key={index}>
                <div className="skeleton-image" />
                <div className="skeleton-text short" />
                <div className="skeleton-text long" />
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="no-products category-empty">
            <p>No products found</p>
            {hasActiveFilters && (
              <button type="button" className="filter-drawer-clear" onClick={clearFilters}>Clear all filters</button>
            )}
          </div>
        ) : (
          <>
            <div className="grid-container">
              {visibleProducts.map((product, index) => (
                <ProductCard
                  key={product.id}
                  priority={index === 0}
                  product={product}
                  formatPrice={formatPrice}
                  onAddToCart={handleAddToCart}
                  onShare={handleShare}
                />
              ))}
            </div>
            {visibleCount < filteredProducts.length && (
              <div className="category-load-more">
                <button type="button" className="view-collection-button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
                  Load more
                </button>
              </div>
            )}
          </>
        )}
      </main>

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

      <FilterDrawer
        open={drawerOpen}
        onClose={closeDrawer}
        bounds={bounds}
        range={range}
        onRangeChange={handleRangeChange}
        categoryOptions={categoryOptions}
        selectedCategories={selectedCategories}
        onToggleCategory={toggleCategory}
        genderOptions={genderOptions}
        selectedGenders={selectedGenders}
        onToggleGender={toggleGender}
        resultCount={filteredProducts.length}
        onClear={clearFilters}
      />

      <Footer />
    </>
  );
};

export default CategoryPage;
