import { useEffect, useRef, useState } from "react";
import { getProductImage, handleImageError } from "../utils/productImage.js";
import RequestState from "./RequestState.js";
import "../styles/stockConfirmDialog.css";

const focusableSelector = [
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[href]",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function StockConfirmDialog({ summary, onCancel, onConfirm, onRetry, onDone = onCancel }) {
  const dialogRef = useRef(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    const firstFocusable = dialogRef.current?.querySelector(focusableSelector);
    if (firstFocusable) firstFocusable.focus();
    else dialogRef.current?.focus();
    return () => previouslyFocused?.focus?.();
  }, []);

  const handleKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!pending && !success) onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...(dialogRef.current?.querySelectorAll(focusableSelector) || [])];
    if (!focusable.length) {
      event.preventDefault();
      dialogRef.current?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      first.focus();
    }
  };

  const confirm = async () => {
    if (pending || success || (summary.requiresAcknowledgement && !acknowledged)) return;
    setPending(true);
    setError(null);
    try {
      const result = await onConfirm();
      setSuccess(typeof result === "string" && result ? result : "Stock update completed successfully.");
    } catch (confirmError) {
      setError(confirmError);
    } finally {
      setPending(false);
    }
  };

  return (
    <div
      className="stock-confirm-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending && !success) onCancel();
      }}
    >
      <section
        ref={dialogRef}
        className={`stock-confirm-dialog ${summary.isReduction ? "is-warning" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-confirm-title"
        tabIndex="-1"
        onKeyDown={handleKeyDown}
      >
        <header className="stock-confirm-header">
          <div>
            <p>Stock change review</p>
            <h2 id="stock-confirm-title">{summary.action}</h2>
          </div>
          <button type="button" onClick={onCancel} disabled={pending || Boolean(success)} aria-label="Close confirmation">
            ×
          </button>
        </header>

        {summary.isReduction && <p className="stock-confirm-warning">This will reduce stock.</p>}
        {summary.largeChangeCount > 0 && (
          <p className="stock-confirm-large-warning">
            This is a large change or will take a shop to zero. Check the quantities carefully before continuing.
          </p>
        )}

        <div className="stock-confirm-changes">
          {summary.changes.length === 0 && <p>No stock quantities need to be moved or removed.</p>}
          {summary.changes.map((change, index) => (
            <article className="stock-confirm-product" key={`${change.productId}-${change.shopName}-${index}`}>
              <img
                src={change.productImage || getProductImage({ id: change.productId, name: change.productName })}
                alt=""
                onError={handleImageError}
              />
              <div>
                <strong>{change.productName}</strong>
                <span>{change.shopName}: {change.before} → {change.after} units</span>
              </div>
            </article>
          ))}
        </div>

        {summary.note && <p className="stock-confirm-note"><strong>Note:</strong> {summary.note}</p>}
        <p className="stock-confirm-actor"><strong>Performed by:</strong> {summary.actorName}</p>

        {summary.requiresAcknowledgement && (
          <label className="stock-confirm-acknowledgement">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              disabled={pending}
            />
            <span>{summary.acknowledgementLabel}</span>
          </label>
        )}

        {error && <RequestState error={error} resource="stock" onRetry={onRetry} />}
        {success && <p className="stock-confirm-success" role="status">{success}</p>}

        <footer className="stock-confirm-actions">
          {success ? (
            <button type="button" onClick={onDone} autoFocus>Done</button>
          ) : (
            <>
              <button type="button" className="stock-confirm-cancel" onClick={onCancel} disabled={pending}>Cancel</button>
              <button
                type="button"
                className="stock-confirm-submit"
                onClick={confirm}
                disabled={pending || Boolean(error) || (summary.requiresAcknowledgement && !acknowledged)}
              >
                {pending ? "Saving…" : "Confirm"}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  );
}

export default StockConfirmDialog;
