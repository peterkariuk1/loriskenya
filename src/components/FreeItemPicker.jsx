import { formatKes } from "../offers/offerModel.js";
import { getProductImage, handleImageError } from "../utils/productImage.js";

// Thumbnails of eligible in-stock products; clicking adds one free unit (up to `max`),
// clicking a picked one again removes it. `picks` maps product id -> count.
// `limitFor(product)` caps how many of one product can be picked (stock).
const FreeItemPicker = ({ products, picks, max, onChange, limitFor = () => Infinity, label = "Pick your free scent" }) => {
  const picked = [...picks.values()].reduce((sum, count) => sum + count, 0);

  const toggle = (product) => {
    const next = new Map(picks);
    const count = next.get(product.id) || 0;
    if (count > 0 && (picked >= max || count >= limitFor(product))) {
      if (count === 1) next.delete(product.id);
      else next.set(product.id, count - 1);
    } else if (picked < max && count < limitFor(product)) {
      next.set(product.id, count + 1);
    } else if (count > 0) {
      next.delete(product.id);
    } else {
      return;
    }
    onChange(next);
  };

  return (
    <fieldset className="free-picker">
      <legend>
        {label} <span>{picked}/{max} chosen</span>
      </legend>
      {products.length === 0 ? (
        <p className="free-picker-empty">No eligible scents are in stock right now.</p>
      ) : (
        <ul>
          {products.map((product) => {
            const count = picks.get(product.id) || 0;
            const full = picked >= max && !count;
            return (
              <li key={product.id}>
                <button
                  type="button"
                  className={count ? "picked" : ""}
                  onClick={() => toggle(product)}
                  aria-pressed={count > 0}
                  disabled={full || limitFor(product) < 1}
                  title={product.name}
                >
                  <img src={getProductImage(product)} alt="" loading="lazy" onError={handleImageError} />
                  {count > 0 && <span className="free-picker-badge">Free{count > 1 ? ` ×${count}` : ""}</span>}
                  <span className="free-picker-name">{product.name}</span>
                  <small>
                    <s>{formatKes(product.price)}</s> FREE
                  </small>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
};

export default FreeItemPicker;
