import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCart } from "../context/CartContext.jsx";
import { getCachedProducts, getProducts } from "../data/productStore.js";
import { describeOffer, formatKes } from "../offers/offerModel.js";
import { computeCartTotals } from "../offers/pricing.js";
import { getOfferShowcase } from "../offers/offerShowcase.js";
import { getStockQuantity } from "../utils/inventory.js";
import { getProductImage, handleImageError } from "../utils/productImage.js";
import FreeItemPicker from "./FreeItemPicker.jsx";
import "../styles/grid.css";
import "../styles/offerCards.css";

const Stepper = ({ value, min = 0, max, onChange, label }) => (
  <div className="quantity-controls offer-stepper" role="group" aria-label={label}>
    <button type="button" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={`Fewer ${label}`}>−</button>
    <span aria-live="polite">{value}</span>
    <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`More ${label}`}>+</button>
  </div>
);

const ProductRow = ({ product, children, selected = false, free = false }) => (
  <li className={`offer-modal-product ${selected ? "selected" : ""}`}>
    <img src={getProductImage(product)} alt="" loading="lazy" onError={handleImageError} />
    <div className="offer-modal-product-info">
      <strong>{product.name}</strong>
      {product.description && <p>{product.description}</p>}
      <span className="offer-modal-product-meta">
        {free ? <><s>{formatKes(product.price)}</s> <b className="offer-free-text">FREE</b></> : formatKes(product.price)}
        {" · "}In stock
      </span>
    </div>
    {children}
  </li>
);

const Summary = ({ totals, note }) => (
  <div className="offer-modal-summary">
    {totals.totalSaved > 0 && <div><span>Regular price</span><s>{formatKes(totals.regularTotal)}</s></div>}
    <div className="offer-modal-total"><span>You pay</span><strong>{formatKes(totals.total)}</strong></div>
    {totals.totalSaved > 0 && <span className="offer-card-save">You save {formatKes(totals.totalSaved)}</span>}
    {note && <p className="offer-modal-note">{note}</p>}
  </div>
);

const BundleBody = ({ offer, showcase, initialProductId, onAdd }) => {
  const { size, eligible, featured, isMixMatch } = showcase;
  const [sets, setSets] = useState(1);
  const [counts, setCounts] = useState(() => (
    eligible.some((product) => product.id === initialProductId) ? { [initialProductId]: 1 } : {}
  ));

  // Fixed bundles: choose how many bundles. Mix & match: choose units per product.
  const perSet = useMemo(() => {
    const map = {};
    Array.from({ length: size }, (_, index) => featured[index % featured.length]).forEach((product) => {
      map[product.id] = (map[product.id] || 0) + 1;
    });
    return map;
  }, [featured, size]);
  const maxSets = Math.max(1, Math.min(...featured.map((product) => Math.floor(getStockQuantity(product) / perSet[product.id]))));
  const selection = isMixMatch
    ? eligible.filter((product) => counts[product.id] > 0).map((product) => ({ product, quantity: counts[product.id] }))
    : featured.map((product) => ({ product, quantity: perSet[product.id] * sets }));
  const units = selection.reduce((sum, line) => sum + line.quantity, 0);
  const totals = computeCartTotals(selection, [offer]);
  const missing = units % size === 0 ? 0 : size - (units % size);
  const ready = units > 0 && missing === 0;

  return (
    <>
      <p className="offer-modal-explain">
        {isMixMatch
          ? `Choose any ${size} scents from the ${eligible.length} below — mix them or repeat a favourite. Every ${size} you add cost ${formatKes(offer.params.bundlePrice)} together.`
          : `This bundle is these ${size} scents together for ${formatKes(offer.params.bundlePrice)}.`}
      </p>
      <ul className="offer-modal-products">
        {(isMixMatch ? eligible : featured).map((product) => (
          <ProductRow key={product.id} product={product} selected={isMixMatch ? counts[product.id] > 0 : true}>
            {isMixMatch && (
              <Stepper
                label={product.name}
                value={counts[product.id] || 0}
                max={getStockQuantity(product)}
                onChange={(value) => setCounts((current) => ({ ...current, [product.id]: Math.max(0, value) }))}
              />
            )}
          </ProductRow>
        ))}
      </ul>
      {!isMixMatch && (
        <div className="offer-modal-row">
          <span>Number of bundles</span>
          <Stepper label="bundles" value={sets} min={1} max={maxSets} onChange={setSets} />
        </div>
      )}
      <Summary
        totals={totals}
        note={units === 0 ? `Pick ${size} scents to see your bundle price.` : missing ? `Add ${missing} more to complete the bundle.` : null}
      />
      <button type="button" className="add-to-cart-btn offer-modal-add" disabled={!ready} onClick={() => onAdd(selection, new Map())}>
        {ready ? `Add ${units} items to cart` : `Select ${missing || size} more`}
      </button>
    </>
  );
};

const GiftBody = ({ offer, showcase, initialProductId, onAdd }) => {
  const { buyQty, freeQty, pickFree, eligible } = showcase;
  const [paidId, setPaidId] = useState(() => (
    eligible.some((product) => product.id === initialProductId) ? initialProductId : showcase.paid.id
  ));
  const paid = eligible.find((product) => product.id === paidId) || showcase.paid;
  const [quantity, setQuantity] = useState(buyQty);
  const [picks, setPicks] = useState(() => new Map());

  const stock = getStockQuantity(paid);
  const freeFor = (qty) => Math.floor(qty / buyQty) * freeQty;
  // Same product: paid plus free units must fit in stock.
  let maxQuantity = stock;
  if (!pickFree) while (maxQuantity > 0 && maxQuantity + freeFor(maxQuantity) > stock) maxQuantity -= 1;
  const entitled = freeFor(quantity);
  const picked = [...picks.values()].reduce((sum, count) => sum + count, 0);

  const changeQuantity = (value) => {
    const next = Math.max(1, Math.min(value, maxQuantity));
    setQuantity(next);
    // Drop picks beyond the new entitlement.
    const allowed = freeFor(next);
    if (picked > allowed) {
      const trimmed = new Map();
      let left = allowed;
      picks.forEach((count, id) => {
        const keep = Math.min(count, left);
        if (keep > 0) trimmed.set(id, keep);
        left -= keep;
      });
      setPicks(trimmed);
    }
  };

  const choosePaid = (id) => {
    setPaidId(id);
    setPicks(new Map());
    setQuantity(buyQty);
  };

  const pickLines = [...picks].map(([id, count]) => ({
    key: `free-${id}`,
    product: eligible.find((product) => product.id === id),
    quantity: count,
    freeFor: offer.id,
  }));
  const totals = computeCartTotals([{ key: "paid", product: paid, quantity }, ...pickLines], [offer]);
  const autoFree = totals.lines.find((line) => line.isFree && line.freeForKey === "paid");
  const ready = quantity >= buyQty && quantity <= maxQuantity && (!pickFree || (entitled > 0 && picked === entitled));

  return (
    <>
      <p className="offer-modal-explain">
        {pickFree
          ? `Pay for ${buyQty} and choose ${freeQty} free scent${freeQty > 1 ? "s" : ""} from this offer — for every ${buyQty} you buy.`
          : `Pay for ${buyQty} and we add ${freeQty} more of the same scent free — for every ${buyQty} you buy.`}
      </p>

      <h4 className="offer-modal-step">{eligible.length > 1 ? "1. Choose the scent you pay for" : "You pay for"}</h4>
      <ul className="offer-modal-products">
        {(eligible.length > 1 ? eligible : [paid]).map((product) => (
          <ProductRow key={product.id} product={product} selected={product.id === paid.id}>
            {eligible.length > 1 && (
              <button
                type="button"
                className={`offer-choose-btn ${product.id === paid.id ? "chosen" : ""}`}
                aria-pressed={product.id === paid.id}
                onClick={() => choosePaid(product.id)}
              >
                {product.id === paid.id ? "Chosen" : "Choose"}
              </button>
            )}
          </ProductRow>
        ))}
      </ul>

      <div className="offer-modal-row">
        <span>Paid units of {paid.name}</span>
        <Stepper label="paid units" value={quantity} min={1} max={maxQuantity} onChange={changeQuantity} />
      </div>
      {quantity < buyQty && <p className="offer-modal-note">Add {buyQty - quantity} more to unlock the free gift.</p>}

      {!pickFree && autoFree && (
        <ul className="offer-modal-products">
          <ProductRow product={paid} free>
            <span className="gift-ribbon gift-ribbon--inline">Free ×{autoFree.quantity}</span>
          </ProductRow>
        </ul>
      )}

      {pickFree && entitled > 0 && (
        <FreeItemPicker
          label={eligible.length > 1 ? "2. Pick your free scent" : "Pick your free scent"}
          products={eligible}
          picks={picks}
          max={entitled}
          onChange={setPicks}
          limitFor={(product) => getStockQuantity(product) - (product.id === paid.id ? quantity : 0)}
        />
      )}

      <Summary
        totals={totals}
        note={pickFree && entitled > picked ? `Choose ${entitled - picked} more free scent${entitled - picked > 1 ? "s" : ""} to continue.` : null}
      />
      <button
        type="button"
        className="add-to-cart-btn offer-modal-add"
        disabled={!ready}
        onClick={() => onAdd([{ product: paid, quantity }], new Map(pickLines.map((line) => [line.product, line.quantity])))}
      >
        {ready ? "Add offer to cart" : pickFree && quantity >= buyQty ? "Pick your free scent first" : `Buy at least ${buyQty}`}
      </button>
    </>
  );
};

// Detail view for bundle and buy-get-free offers, built on the product modal styles.
const OfferModal = ({ offer, initialProductId = null, onClose }) => {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const [products, setProducts] = useState(getCachedProducts);
  const [loading, setLoading] = useState(() => getCachedProducts().length === 0);
  const [added, setAdded] = useState(false);
  const { addToCart, addFreeItem } = useCart();

  useEffect(() => {
    let active = true;
    getProducts()
      .then((all) => { if (active) setProducts(all); })
      .catch((error) => console.error("Error loading offer products:", error))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      previousFocus?.focus?.();
    };
  }, []);

  const showcase = useMemo(() => getOfferShowcase(offer, products), [offer, products]);

  const handleAdd = (paidLines, freePicks) => {
    paidLines.forEach(({ product, quantity }) => addToCart(product, quantity));
    freePicks.forEach((quantity, product) => addFreeItem(product, offer.id, quantity));
    setAdded(true);
  };

  const label = offer.type === "bundle"
    ? "Exclusive bundle"
    : `Buy ${offer.params.buyQty} + get ${offer.params.freeQty} free`;

  return (
    <div className="product-modal-overlay" onClick={onClose}>
      <div
        className="product-modal-content offer-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="offer-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button ref={closeRef} type="button" className="modal-close-btn" onClick={onClose} aria-label="Close offer">×</button>
        <div className="offer-modal-inner">
          <span className="offer-card-label">{label}</span>
          <h2 id="offer-modal-title" className="product-modal-name">{offer.name}</h2>
          <p className="offer-modal-deal">{describeOffer(offer)}</p>

          {added ? (
            <div className="offer-modal-added" role="status">
              <p>Added to your cart. Offer prices are applied at checkout.</p>
              <div>
                <Link to="/checkout" className="add-to-cart-btn">View cart</Link>
                <button type="button" className="offer-choose-btn" onClick={onClose}>Continue shopping</button>
              </div>
            </div>
          ) : loading ? (
            <p className="offer-modal-note">Loading products…</p>
          ) : !showcase ? (
            <p className="offer-modal-note">The products in this offer are out of stock right now.</p>
          ) : offer.type === "bundle" ? (
            <BundleBody offer={offer} showcase={showcase} initialProductId={initialProductId} onAdd={handleAdd} />
          ) : (
            <GiftBody offer={offer} showcase={showcase} initialProductId={initialProductId} onAdd={handleAdd} />
          )}

          <Link className="offer-modal-link" to={`/offers/${offer.id}`} onClick={onClose}>See every product in this offer</Link>
        </div>
      </div>
    </div>
  );
};

export default OfferModal;
