import { useTransition } from "react";
import { Link } from "react-router-dom";

// Columns the grid is currently rendering, so "View more" always adds one full row.
const getColumnCount = (grid) => {
  if (!grid) return 1;
  return window.getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length || 1;
};

// Homepage grid footer: "View more" reveals the next row in place (products are already
// in the shared product cache), and a normal link keeps the category page reachable.
const GridViewMore = ({ gridRef, visibleCount, total, onShowMore, viewAllTo, viewAllLabel }) => {
  const [isPending, startTransition] = useTransition();

  const handleClick = () => {
    if (isPending) return;
    const columns = getColumnCount(gridRef.current);
    // Round up so a partly filled last row is completed plus one more row.
    const next = Math.ceil((visibleCount + columns) / columns) * columns;
    startTransition(() => onShowMore(Math.min(next, total)));
  };

  return (
    <div className="grid-view-more">
      {visibleCount < total && (
        <button
          type="button"
          className="view-collection-button"
          onClick={handleClick}
          aria-busy={isPending}
          aria-disabled={isPending}
        >
          {isPending ? "Loading…" : "View more"}
        </button>
      )}
      <Link to={viewAllTo} className="grid-view-all-link">{viewAllLabel}</Link>
    </div>
  );
};

export default GridViewMore;
