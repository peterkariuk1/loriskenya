import { useState } from "react";
import { loadStockReconciliation, RECONCILE_PRODUCTS_PER_BATCH, writeStockReconciliationBatch } from "../data/stockReconciliation.js";
import "../styles/stockTools.css";

const describe = (row) => [
  `${row.product.name || row.product.id}: ${row.currentTotal} / ${row.currentInStock} → ${row.computedTotal} / ${row.computedInStock}`,
  ...row.shops.map((shop) => `  ${shop.shopId}: ${shop.quantity}`),
].join("\n");

// Keep this super-admin drift check available permanently; details stay collapsed until requested.
export default function ReconcileStockTotals() {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState(null);
  const [failed, setFailed] = useState([]);
  const [verification, setVerification] = useState(null);
  const [error, setError] = useState("");

  const loadPreview = async () => {
    setLoading(true); setError(""); setConfirmed(false); setFailed([]); setVerification(null);
    try { setPreview(await loadStockReconciliation()); }
    catch (cause) { setError(`Could not read stock totals (${cause.code || cause.message}).`); }
    finally { setLoading(false); }
  };

  const reconcile = async (retryOnly = false) => {
    if (!preview) return;
    setRunning(true); setError(""); setFailed([]); setVerification(null);
    const batches = retryOnly ? failed : preview.plan.batches;
    const failures = [];
    let processed = retryOnly ? 0 : 0;
    for (let index = 0; index < batches.length; index += 1) {
      try {
        await writeStockReconciliationBatch(batches[index]);
      } catch (cause) {
        failures.push({ index, rows: batches[index], message: cause.message || cause.code || "Unknown error" });
      }
      processed += batches[index].length;
      setProgress({ processed, total: batches.reduce((sum, batch) => sum + batch.length, 0) });
    }
    setFailed(failures);
    try {
      const fresh = await loadStockReconciliation();
      setPreview(fresh);
      setVerification(fresh.plan.mismatches);
    } catch (cause) {
      setError(`Writes finished, but verification could not read stock (${cause.code || cause.message}).`);
    }
    setRunning(false);
  };

  return <section className="stock-tool-panel" aria-label="Reconcile stock totals">
    <details>
      <summary>Reconcile stock totals</summary>
      <p>Compare product totals with the sum of shop stock, including inactive shops.</p>
      <div className="stock-tool-actions">
        <button type="button" className="stock-tool-button" onClick={loadPreview} disabled={loading || running}>
          {loading ? "Reading…" : "Load preview"}
        </button>
        {preview && <button type="button" className="stock-tool-secondary" onClick={() => navigator.clipboard?.writeText(preview.plan.mismatches.map(describe).join("\n"))}>
          Download list (copy text)
        </button>}
      </div>
      {error && <p className="stock-tool-error" role="alert">{error}</p>}
      {preview && <>
        <p>{preview.plan.mismatches.length} mismatches · {preview.products.length} products · {preview.stockRows.length} shop stock rows · {preview.plan.orphans.length} orphan stock rows</p>
        {preview.plan.orphans.length > 0 && <p>Orphan rows (product no longer exists): {preview.plan.orphans.map((row) => row.id).join(", ")}. These rows will not be deleted.</p>}
        {preview.plan.mismatches.length > 0 && <div className="table-container"><table><thead><tr><th>Product</th><th>Current total</th><th>Current inStock</th><th>Computed total</th><th>Computed inStock</th><th>Per-shop breakdown</th></tr></thead>
          <tbody>{preview.plan.mismatches.map((row) => <tr key={row.product.id}><td>{row.product.name || row.product.id}</td><td>{row.currentTotal ?? "missing"}</td><td>{String(row.currentInStock)}</td><td>{row.computedTotal}</td><td>{String(row.computedInStock)}</td><td>{row.shops.map((shop) => `${shop.shopId}: ${shop.quantity}`).join(", ") || "No shop stock"}</td></tr>)}</tbody></table></div>}
        {preview.plan.mismatches.length > 0 && !confirmed && <label className="stock-tool-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> I reviewed the preview and want to update these product totals.</label>}
        {preview.plan.mismatches.length > 0 && <button className="stock-tool-button" type="button" disabled={!confirmed || running} onClick={() => reconcile(false)}>Confirm and reconcile</button>}
        {running && progress && <p>Updated {progress.processed} of {progress.total} products.</p>}
        {failed.length > 0 && <><ul>{failed.map((item) => <li key={item.index}>Batch {item.index + 1} ({item.rows.length} products) failed: {item.message}</li>)}</ul><button type="button" className="stock-tool-button" disabled={running} onClick={() => reconcile(true)}>Retry failed batches</button></>}
        {verification && <p>{verification.length === 0 ? "Verification passed: no product total mismatches remain." : `Verification found ${verification.length} remaining mismatches.`}</p>}
        <small>Maximum batch size: {RECONCILE_PRODUCTS_PER_BATCH} product updates.</small>
      </>}
    </details>
  </section>;
}
