import "../styles/offerPrice.css";

// Price with any price cut applied: regular price struck through, new price emphasised,
// and a small "-X%" or "SALE" tag. `display` comes from getDisplayPrice().
const OfferPrice = ({ display, formatPrice, className = "" }) => {
  const onSale = display.price < display.regularPrice;
  return (
    <span className={`offer-price ${onSale ? "on-sale" : ""} ${className}`.trim()}>
      {onSale && (
        <s className="offer-price-was">
          <span className="visually-hidden">Was </span>{formatPrice(display.regularPrice)}
        </s>
      )}
      <span className="offer-price-now">
        {onSale && <span className="visually-hidden">Now </span>}{formatPrice(display.price)}
      </span>
      {onSale && display.tag && <span className="offer-sale-tag">{display.tag}</span>}
    </span>
  );
};

export default OfferPrice;
