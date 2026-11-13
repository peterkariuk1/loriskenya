import { describeOffer, formatKes } from "../offers/offerModel.js";
import { getProductImage, handleImageError } from "../utils/productImage.js";
import "../styles/offerCards.css";

const openOnKey = (onOpen) => (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    onOpen();
  }
};

// Fanned, overlapping product images for bundle cards.
const STACK_LAYOUTS = {
  1: [{ x: 50, r: 0 }],
  2: [{ x: 34, r: -7 }, { x: 66, r: 6 }],
  3: [{ x: 26, r: -9 }, { x: 50, r: 0 }, { x: 74, r: 8 }],
  4: [{ x: 20, r: -11 }, { x: 40, r: -4 }, { x: 60, r: 4 }, { x: 80, r: 11 }],
};

export const BundleOfferCard = ({ offer, showcase, onOpen }) => {
  const { featured, isMixMatch, size, bundlePrice, regularTotal, saving } = showcase;
  const layout = STACK_LAYOUTS[featured.length] || STACK_LAYOUTS[3];
  const middle = (featured.length - 1) / 2;
  return (
    <article
      className="offer-card offer-card--bundle"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={openOnKey(onOpen)}
      aria-label={`${offer.name}: ${describeOffer(offer)}. View bundle`}
    >
      <div className="offer-card-top">
        <span className="offer-card-label">Exclusive bundle</span>
        {isMixMatch && <span className="offer-card-chip">Mix &amp; match</span>}
      </div>

      <div className="bundle-stack" aria-hidden="true">
        {featured.map((product, index) => (
          <img
            key={product.id}
            src={getProductImage(product)}
            alt=""
            loading="lazy"
            onError={handleImageError}
            style={{
              left: `${layout[index].x}%`,
              transform: `translateX(-50%) rotate(${layout[index].r}deg)`,
              zIndex: 10 - Math.round(Math.abs(index - middle) * 2),
            }}
          />
        ))}
        {isMixMatch && <span className="bundle-stack-more">+ more</span>}
      </div>

      <div className="offer-card-body">
        <p className="offer-card-count">{size} products</p>
        <h3 className="offer-card-name">{offer.name}</h3>
        <p className="offer-card-sub">
          {isMixMatch
            ? `Mix and match any ${size} of ${showcase.eligible.length} eligible scents`
            : featured.map((product) => product.name).join(" + ")}
        </p>
        <div className="offer-card-prices">
          <strong>{formatKes(bundlePrice)}</strong>
          {regularTotal > bundlePrice && (
            <s>{isMixMatch ? "e.g. " : ""}{formatKes(regularTotal)}</s>
          )}
        </div>
        <div className="offer-card-footer">
          {saving > 0 && <span className="offer-card-save">Save {isMixMatch ? "up to " : ""}{formatKes(saving)}</span>}
          <span className="offer-card-cta">View bundle →</span>
        </div>
      </div>
    </article>
  );
};

const MAX_UNITS_SHOWN = 3;

export const GiftOfferCard = ({ offer, showcase, onOpen }) => {
  const { buyQty, freeQty, pickFree, paid, freeSamples, isMixMatch, saving } = showcase;
  const paidShown = Math.min(buyQty, MAX_UNITS_SHOWN);
  return (
    <article
      className="offer-card offer-card--gift"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={openOnKey(onOpen)}
      aria-label={`${offer.name}: ${describeOffer(offer)}. View offer`}
    >
      <div className="offer-card-top">
        <span className="offer-card-label gift-label">Buy {buyQty} + get {freeQty} free</span>
      </div>

      <div className="gift-stage" aria-hidden="true">
        <div className="gift-paid">
          {Array.from({ length: paidShown }, (_, index) => (
            <img key={index} src={getProductImage(paid)} alt="" loading="lazy" onError={handleImageError} />
          ))}
          {buyQty > MAX_UNITS_SHOWN && <span className="gift-count">×{buyQty}</span>}
          <span className="gift-caption">You pay</span>
        </div>
        <span className="gift-plus">+</span>
        <div className={`gift-free ${pickFree ? "gift-free--pick" : ""}`}>
          <span className="gift-ribbon">Free</span>
          {pickFree ? (
            <>
              <div className="gift-pick-fan">
                {freeSamples.map((product) => (
                  <img key={product.id} src={getProductImage(product)} alt="" loading="lazy" onError={handleImageError} />
                ))}
              </div>
              <span className="gift-pick-text">Pick your free scent</span>
            </>
          ) : (
            <img src={getProductImage(paid)} alt="" loading="lazy" onError={handleImageError} />
          )}
          {freeQty > 1 && <span className="gift-count">×{freeQty}</span>}
        </div>
      </div>

      <div className="offer-card-body">
        <h3 className="offer-card-name">{offer.name}</h3>
        <p className="offer-card-sub">
          {pickFree
            ? `Buy ${buyQty} ${isMixMatch ? "eligible scents" : paid.name}, then choose ${freeQty} free from ${showcase.eligible.length} in-stock scents`
            : isMixMatch
              ? `Buy ${buyQty} of any eligible scent, get ${freeQty} more of the same free`
              : `Buy ${buyQty} ${paid.name}, get ${freeQty} more free`}
        </p>
        <div className="offer-card-footer">
          {saving > 0 && (
            <span className="offer-card-save">
              {pickFree ? `Gift worth up to ${formatKes(saving)}` : `${freeQty} free · worth ${formatKes(saving)}`}
            </span>
          )}
          <span className="offer-card-cta">Claim offer →</span>
        </div>
      </div>
    </article>
  );
};
