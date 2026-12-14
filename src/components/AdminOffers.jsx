import { useEffect, useMemo, useState } from "react";
import { collection, deleteDoc, doc, getDocs, orderBy, query, updateDoc, where } from "firebase/firestore";
import { FiAlertTriangle, FiCopy, FiEdit, FiPause, FiPlay, FiTrash2 } from "react-icons/fi";
import { db } from "../../firebase/firebaseConfig";
import { getProducts } from "../data/productStore.js";
import { invalidateOffers } from "../data/offerStore.js";
import { saveOffer } from "../data/offerAdmin.js";
import { productPermissions, isSuperAdmin } from "../utils/adminAccess.js";
import { buildInventoryViewProducts } from "../utils/shopInventory.js";
import RequestState from "./RequestState.js";
import {
  describeOffer,
  describeTargets,
  getOfferStatus,
  OFFER_NAME_MAX,
  OFFER_TYPES,
  STATUS,
  toDate,
} from "../offers/offerModel.js";
import OfferForm from "./OfferForm.jsx";
import "../styles/update.css";
import "../styles/offers.css";

const STATUS_CLASS = {
  [STATUS.ACTIVE]: "active",
  [STATUS.SCHEDULED]: "scheduled",
  [STATUS.PAUSED]: "paused",
  [STATUS.EXPIRED]: "expired",
};

const formatDateTime = (value) => {
  const date = toDate(value);
  return date ? date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" }) : "—";
};

const typeLabel = (type) => OFFER_TYPES.find((item) => item.value === type)?.label || type;

function AdminOffers({ actor }) {
  const [offers, setOffers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [formState, setFormState] = useState(null); // { offer, isDuplicate }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const inventoryActor = useMemo(() => ({
    profile: actor?.profile,
    shop: actor?.shop,
  }), [actor?.profile, actor?.shop]);
  const stockAvailabilityKnown = isSuperAdmin(actor?.profile)
    || productPermissions(actor?.profile, actor?.shop).editStock;

  // One query for the list; products come from the shared product cache.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const stockPermission = productPermissions(actor?.profile, actor?.shop).editStock;
    Promise.all([
      getDocs(query(collection(db, "offers"), orderBy("createdAt", "desc"))),
      getProducts(),
      !isSuperAdmin(actor?.profile) && stockPermission && actor?.shop?.id
        ? getDocs(query(collection(db, "shop_stock"), where("shopId", "==", actor.shop.id)))
        : Promise.resolve(null),
    ])
      .then(([snapshot, allProducts, stockSnapshot]) => {
        if (!active) return;
        setOffers(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
        setProducts(buildInventoryViewProducts(
          allProducts,
          stockSnapshot?.docs.map((item) => ({ id: item.id, ...item.data() })) || [],
          { actor: inventoryActor, selectedShopId: "all" }
        ));
      })
      .catch((loadError) => {
        console.error("Error loading offers:", loadError);
        if (active) setError(loadError);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [actor?.profile, actor?.shop, inventoryActor, loadAttempt]);

  // Statuses are computed from the clock, so refresh them while the page is open.
  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(intervalId);
  }, []);

  const sortedProducts = useMemo(
    () => [...products].sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""))),
    [products]
  );

  const patchOffer = async (offer, patch, message) => {
    setBusyId(offer.id);
    try {
      await updateDoc(doc(db, "offers", offer.id), patch);
      invalidateOffers();
      setOffers((current) => current.map((item) => (item.id === offer.id ? { ...item, ...patch } : item)));
      setActionMessage({ type: "success", text: message });
    } catch (patchError) {
      console.error("Error updating offer:", patchError);
      setActionMessage({ type: "error", text: `Could not update "${offer.name}" (${patchError.code || "unknown error"}).` });
    } finally {
      setBusyId(null);
    }
  };

  // Only one offer can be in the banner: turning it on clears it everywhere else atomically.
  const toggleBanner = async (offer) => {
    if (offer.showInBanner) {
      await patchOffer(offer, { showInBanner: false }, `"${offer.name}" removed from the banner.`);
      return;
    }
    setBusyId(offer.id);
    try {
      const { clearedIds } = await saveOffer({ id: offer.id, data: { showInBanner: true } });
      invalidateOffers();
      setOffers((current) => current.map((item) => {
        if (item.id === offer.id) return { ...item, showInBanner: true, bannerSelectedAt: new Date() };
        return clearedIds.includes(item.id) ? { ...item, showInBanner: false } : item;
      }));
      const replaced = offers.filter((item) => clearedIds.includes(item.id)).map((item) => `"${item.name}"`);
      setActionMessage({
        type: "success",
        text: `"${offer.name}" is now in the banner${replaced.length ? `, replacing ${replaced.join(", ")}` : ""}.`,
      });
    } catch (bannerError) {
      console.error("Error selecting banner offer:", bannerError);
      setActionMessage({ type: "error", text: `Could not put "${offer.name}" in the banner (${bannerError.code || bannerError.message || "unknown error"}).` });
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicate = (offer) => {
    const end = toDate(offer.endAt);
    setFormState({
      isDuplicate: true,
      offer: {
        ...offer,
        name: `Copy of ${offer.name}`.slice(0, OFFER_NAME_MAX),
        startAt: new Date(),
        endAt: end && end > new Date() ? end : null,
        paused: false,
        showInBanner: false,
      },
    });
  };

  const handleSaved = (saved, isNew, clearedIds = []) => {
    invalidateOffers();
    setOffers((current) => {
      const cleared = current.map((item) => (clearedIds.includes(item.id) ? { ...item, showInBanner: false } : item));
      return isNew ? [saved, ...cleared] : cleared.map((item) => (item.id === saved.id ? saved : item));
    });
    setActionMessage({ type: "success", text: `"${saved.name}" ${isNew ? "created" : "saved"}.` });
    setFormState(null);
    setNow(new Date());
  };

  const handleDelete = async () => {
    const target = deleteTarget;
    setBusyId(target.id);
    try {
      await deleteDoc(doc(db, "offers", target.id));
      invalidateOffers();
      setOffers((current) => current.filter((item) => item.id !== target.id));
      setActionMessage({ type: "success", text: `"${target.name}" deleted.` });
      setDeleteTarget(null);
    } catch (deleteError) {
      console.error("Error deleting offer:", deleteError);
      setActionMessage({ type: "error", text: `Could not delete "${target.name}" (${deleteError.code || "unknown error"}).` });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="update-products-container">
      <div className="update-header">
        <div className="update-header-title">
          <h2>Offers</h2>
        </div>
        <div className="update-actions">
          <button type="button" className="offer-create-btn" onClick={() => setFormState({ offer: null })} disabled={loading || Boolean(error)}>
            Create offer
          </button>
        </div>
      </div>

      {actionMessage && (
        <div className={`update-action-message ${actionMessage.type}`} role="status">
          <span>{actionMessage.text}</span>
          <button type="button" onClick={() => setActionMessage(null)} aria-label="Dismiss message">×</button>
        </div>
      )}

      {loading || error || offers.length === 0 ? (
        <RequestState
          loading={loading}
          error={error}
          isEmpty={offers.length === 0}
          resource="offers"
          loadingMessage="Loading offers..."
          emptyMessage="No offers are configured yet."
          onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
        />
      ) : (
        <div className="update-table-container">
          <table className="update-products-table offers-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Applies to</th>
                <th>Status</th>
                <th>Ends</th>
                <th>Show in banner</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {offers.map((offer) => {
                const status = getOfferStatus(offer, now);
                const busy = busyId === offer.id;
                return (
                  <tr key={offer.id}>
                    <td className="update-product-name"><div>{offer.name}</div></td>
                    <td>
                      <div>{typeLabel(offer.type)}</div>
                      <span className="update-product-id">{describeOffer(offer)}</span>
                    </td>
                    <td>
                      <div>{describeTargets(offer, products)}</div>
                      <span className="update-product-id">{offer.targetType === "categories" ? "Categories" : "Products"}</span>
                    </td>
                    <td><span className={`offer-status-badge ${STATUS_CLASS[status]}`}>{status}</span></td>
                    <td>{formatDateTime(offer.endAt)}</td>
                    <td>
                      <button
                        type="button"
                        role="switch"
                        className="offer-switch"
                        aria-checked={Boolean(offer.showInBanner)}
                        aria-label={`Show ${offer.name} in banner`}
                        disabled={busy}
                        onClick={() => toggleBanner(offer)}
                      >
                        <span aria-hidden="true" />
                      </button>
                    </td>
                    <td className="update-actions-cell offer-actions-cell">
                      <button type="button" className="update-action-btn update-edit-btn" onClick={() => setFormState({ offer })} disabled={busy}>
                        <FiEdit aria-hidden="true" /> Edit
                      </button>
                      {status !== STATUS.EXPIRED && (
                        <button
                          type="button"
                          className="update-action-btn update-stock-btn"
                          disabled={busy}
                          onClick={() => patchOffer(offer, { paused: !offer.paused }, `"${offer.name}" ${offer.paused ? "resumed" : "paused"}.`)}
                        >
                          {offer.paused ? <><FiPlay aria-hidden="true" /> Resume</> : <><FiPause aria-hidden="true" /> Pause</>}
                        </button>
                      )}
                      <button type="button" className="update-action-btn update-cancel-btn" onClick={() => handleDuplicate(offer)} disabled={busy}>
                        <FiCopy aria-hidden="true" /> Duplicate
                      </button>
                      <button type="button" className="update-action-btn update-delete-btn" onClick={() => setDeleteTarget(offer)} disabled={busy}>
                        <FiTrash2 aria-hidden="true" /> Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {formState && (
        <OfferForm
          offer={formState.offer}
          isDuplicate={formState.isDuplicate}
          products={sortedProducts}
          stockAvailabilityKnown={stockAvailabilityKnown}
          otherOffers={offers}
          onClose={() => setFormState(null)}
          onSaved={handleSaved}
        />
      )}

      {deleteTarget && (
        <div className="update-modal-backdrop" onClick={() => busyId || setDeleteTarget(null)}>
          <div
            className="update-delete-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-offer-title"
            aria-describedby="delete-offer-warning"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="update-modal-header">
              <FiAlertTriangle className="update-warning-icon" aria-hidden="true" />
              <h3 id="delete-offer-title">Delete offer</h3>
            </div>
            <div className="update-modal-content">
              <p id="delete-offer-warning">Delete "{deleteTarget.name}"? This cannot be undone.</p>
              <p className="update-delete-note">It disappears from the storefront and POS straight away. Past sales keep their own record of it.</p>
            </div>
            <div className="update-modal-actions">
              <button type="button" className="update-cancel-btn" onClick={() => setDeleteTarget(null)} disabled={Boolean(busyId)}>Cancel</button>
              <button type="button" className="update-delete-confirm-btn" onClick={handleDelete} disabled={Boolean(busyId)}>
                {busyId ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminOffers;
