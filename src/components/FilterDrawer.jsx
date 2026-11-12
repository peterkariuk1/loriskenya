import { useEffect, useRef, useState } from "react";
import { FiChevronDown, FiX } from "react-icons/fi";

const formatPrice = (value) => `KSh ${Number(value).toLocaleString()}`;

const FilterSection = ({ id, title, children }) => {
  const [expanded, setExpanded] = useState(true);
  return (
    <section className="filter-drawer-section">
      <button
        type="button"
        className="filter-drawer-section-toggle"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((value) => !value)}
      >
        {title}
        <FiChevronDown aria-hidden="true" />
      </button>
      <div id={id} className="filter-drawer-section-body" hidden={!expanded}>
        {children}
      </div>
    </section>
  );
};

// Number inputs commit on blur/Enter so typing "1" on the way to "1500" doesn't clamp mid-edit.
const PriceInput = ({ label, value, onCommit }) => (
  <label className="price-input">
    <span>{label}</span>
    <input
      key={value}
      type="number"
      inputMode="numeric"
      defaultValue={value}
      onBlur={(event) => onCommit(event.currentTarget.value)}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  </label>
);

// Checkbox list with small counts; options with nothing to show are hidden unless selected.
const OptionList = ({ options, selected, onToggle, emptyText }) => {
  const visibleOptions = options.filter((option) => option.count > 0 || selected.includes(option.key));
  if (visibleOptions.length === 0) return <p className="filter-empty">{emptyText}</p>;
  return (
    <ul className="filter-category-list">
      {visibleOptions.map((option) => (
        <li key={option.key}>
          <label className={option.count === 0 ? "disabled" : ""}>
            <input
              type="checkbox"
              checked={selected.includes(option.key)}
              disabled={option.count === 0 && !selected.includes(option.key)}
              onChange={() => onToggle(option.key)}
            />
            <span className="filter-category-label">{option.label}</span>
            <span className="filter-category-count">{option.count}</span>
          </label>
        </li>
      ))}
    </ul>
  );
};

const FilterDrawer = ({
  open,
  onClose,
  bounds,
  range,
  onRangeChange,
  categoryOptions,
  selectedCategories,
  onToggleCategory,
  genderOptions,
  selectedGenders = [],
  onToggleGender,
  resultCount,
  onClear,
}) => {
  const closeButtonRef = useRef(null);
  const span = Math.max(1, bounds.max - bounds.min);
  const sliderDisabled = bounds.max <= bounds.min;

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    const handleKeyDown = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus?.();
    };
  }, [open, onClose]);

  const setMin = (value) => {
    const next = Number(value);
    if (!Number.isFinite(next)) return;
    onRangeChange({ min: Math.min(next, range.max), max: range.max });
  };

  const setMax = (value) => {
    const next = Number(value);
    if (!Number.isFinite(next)) return;
    onRangeChange({ min: range.min, max: Math.max(next, range.min) });
  };

  return (
    <div className={`filter-drawer-root${open ? " open" : ""}`} inert={!open}>
      <div className="filter-drawer-overlay" onClick={onClose} aria-hidden="true" />
      <aside
        className="filter-drawer"
        role="dialog"
        aria-modal={open ? "true" : undefined}
        aria-labelledby="filter-drawer-title"
      >
        <div className="filter-drawer-header">
          <h2 id="filter-drawer-title">FILTER</h2>
          <button ref={closeButtonRef} type="button" className="filter-drawer-close" onClick={onClose} aria-label="Close filters">
            <FiX aria-hidden="true" />
          </button>
        </div>

        <div className="filter-drawer-body">
          <FilterSection id="filter-price" title="Price range">
            <div
              className="price-slider"
              style={{
                "--range-start": (range.min - bounds.min) / span,
                "--range-end": (range.max - bounds.min) / span,
              }}
            >
              <input
                type="range"
                min={bounds.min}
                max={bounds.max}
                value={range.min}
                disabled={sliderDisabled}
                style={{ zIndex: range.min > bounds.max - span / 2 ? 2 : 1 }}
                onChange={(event) => setMin(event.target.value)}
                aria-label="Minimum price"
              />
              <input
                type="range"
                min={bounds.min}
                max={bounds.max}
                value={range.max}
                disabled={sliderDisabled}
                onChange={(event) => setMax(event.target.value)}
                aria-label="Maximum price"
              />
            </div>
            <div className="price-inputs">
              <PriceInput label="Min" value={range.min} onCommit={setMin} />
              <span aria-hidden="true">–</span>
              <PriceInput label="Max" value={range.max} onCommit={setMax} />
            </div>
            <p className="price-bounds">{formatPrice(bounds.min)} – {formatPrice(bounds.max)}</p>
          </FilterSection>

          <FilterSection id="filter-categories" title="Categories">
            <OptionList
              options={categoryOptions}
              selected={selectedCategories}
              onToggle={onToggleCategory}
              emptyText="No categories in this price range"
            />
          </FilterSection>

          {genderOptions && (
            <FilterSection id="filter-genders" title="For">
              <OptionList
                options={genderOptions}
                selected={selectedGenders}
                onToggle={onToggleGender}
                emptyText="No products in this price range"
              />
            </FilterSection>
          )}
        </div>

        <div className="filter-drawer-footer">
          <button type="button" className="filter-drawer-submit" onClick={onClose}>
            View {resultCount} {resultCount === 1 ? "product" : "products"}
          </button>
          <button type="button" className="filter-drawer-clear" onClick={onClear}>
            Clear all
          </button>
        </div>
      </aside>
    </div>
  );
};

export default FilterDrawer;
