import { useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteField,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { FiEdit, FiPlus, FiSearch } from "react-icons/fi";
import { db } from "../../firebase/firebaseConfig.js";
import ShopDeletionManager from "./ShopDeletionManager.jsx";
import ReconcileStockTotals from "./ReconcileStockTotals.jsx";
import { isSuperAdmin } from "../utils/adminAccess.js";
import "../styles/shops.css";

const createDefaultPermissions = () => ({
  dashboard: false,
  offers: false,
  customers: false,
  orders: false,
  products: { editStock: false, editProduct: false },
});

const createShopForm = (isMain = false) => ({
  name: "",
  active: true,
  isMain,
  permissions: createDefaultPermissions(),
});

const getUserLabel = (user) => {
  const name = [user.firstName, user.lastName || user.secondName].filter(Boolean).join(" ");
  return name || user.displayName || user.email || user.phone || user.uid;
};

const getUserSearchText = (user) => [
  user.firstName,
  user.lastName,
  user.secondName,
  user.displayName,
  user.email,
  user.phone,
  user.whatsappNumber,
].filter(Boolean).join(" ").toLowerCase();

function Shops({ actor }) {
  const [shops, setShops] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedShopId, setSelectedShopId] = useState("");
  const [editingShopId, setEditingShopId] = useState(null);
  const [form, setForm] = useState(() => createShopForm());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [assigningUid, setAssigningUid] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const [shopSnapshot, userSnapshot] = await Promise.all([
        getDocs(query(collection(db, "shops"), orderBy("name"))),
        getDocs(collection(db, "users")),
      ]);
      const nextShops = shopSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      const nextUsers = userSnapshot.docs.map((item) => ({ uid: item.id, ...item.data() }));
      setShops(nextShops);
      setUsers(nextUsers);
      setSelectedShopId((current) => (
        nextShops.some((item) => item.id === current) ? current : nextShops[0]?.id || ""
      ));
    } catch (loadError) {
      console.error("Unable to load shops and users:", loadError);
      setError(`Could not load shop management data (${loadError.code || "unknown error"}).`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const [shopSnapshot, userSnapshot] = await Promise.all([
          getDocs(query(collection(db, "shops"), orderBy("name"))),
          getDocs(collection(db, "users")),
        ]);
        if (!active) return;
        const nextShops = shopSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
        const nextUsers = userSnapshot.docs.map((item) => ({ uid: item.id, ...item.data() }));
        setShops(nextShops);
        setUsers(nextUsers);
        setSelectedShopId((current) => (
          nextShops.some((item) => item.id === current) ? current : nextShops[0]?.id || ""
        ));
      } catch (loadError) {
        console.error("Unable to load shops and users:", loadError);
        if (active) setError(`Could not load shop management data (${loadError.code || "unknown error"}).`);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, []);

  const selectedShop = shops.find((item) => item.id === selectedShopId) || null;
  const selectedShopClosing = selectedShop?.status === "closing";
  const assignedAdmins = users.filter((user) => (
    user.role === "admin" && user.shopId === selectedShopId && user.source !== "internal-client"
  ));
  const eligibleUsers = users.filter((user) => (
    user.uid
    && user.source !== "internal-client"
    && (user.role === "customer" || user.role === "admin")
  ));
  const visibleUsers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return eligibleUsers;
    return eligibleUsers.filter((user) => getUserSearchText(user).includes(term));
  }, [eligibleUsers, search]);

  const startNewShop = () => {
    setEditingShopId(null);
    setForm(createShopForm(shops.length === 0));
    setNotice("");
    setError("");
  };

  const editShop = (shop) => {
    setEditingShopId(shop.id);
    setForm({
      name: shop.name || "",
      active: shop.active === true,
      isMain: shop.isMain === true,
      permissions: {
        ...createDefaultPermissions(),
        ...(shop.permissions || {}),
        products: {
          ...createDefaultPermissions().products,
          ...(shop.permissions?.products || {}),
        },
      },
    });
    setNotice("");
    setError("");
  };

  const updatePermission = (key, value) => {
    setForm((current) => ({
      ...current,
      permissions: { ...current.permissions, [key]: value },
    }));
  };

  const updateProductPermission = (key, value) => {
    setForm((current) => ({
      ...current,
      permissions: {
        ...current.permissions,
        products: { ...current.permissions.products, [key]: value },
      },
    }));
  };

  const saveShop = async (event) => {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setError("Enter a shop name.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const batch = writeBatch(db);
      const shopRef = editingShopId
        ? doc(db, "shops", editingShopId)
        : doc(collection(db, "shops"));
      const shopId = shopRef.id;
      const now = serverTimestamp();
      const mainShopsToClear = form.isMain
        ? shops.filter((item) => item.isMain && item.id !== shopId)
        : [];
      if (mainShopsToClear.length + 1 > 9) {
        setError("The rules access-call limit permits updating at most 9 shop/directory pairs at once. Correct extra main-shop flags before retrying.");
        return;
      }

      if (form.isMain) {
        mainShopsToClear.forEach((item) => {
          batch.update(doc(db, "shops", item.id), { isMain: false, updatedAt: now });
        });
      }

      const shopData = {
        name,
        active: form.active,
        isMain: form.isMain,
        permissions: form.permissions,
        updatedAt: now,
      };
      if (!editingShopId) shopData.createdAt = now;
      batch.set(shopRef, shopData, { merge: Boolean(editingShopId) });
      batch.set(doc(db, "shop_directory", shopId), {
        shopId,
        name,
        active: form.active,
      }, { merge: true });
      await batch.commit();

      setSelectedShopId(shopId);
      setEditingShopId(shopId);
      setNotice(`"${name}" saved.`);
      await loadData();
    } catch (saveError) {
      console.error("Unable to save shop:", saveError);
      setError(`Could not save this shop (${saveError.code || "unknown error"}).`);
    } finally {
      setSaving(false);
    }
  };

  const assignAdmin = async (user) => {
    if (!selectedShop || selectedShopClosing) return;
    if (user.shopId && user.shopId !== selectedShop.id) {
      const currentShopName = shops.find((item) => item.id === user.shopId)?.name || "another shop";
      if (!window.confirm(`Move ${getUserLabel(user)} from ${currentShopName} to ${selectedShop.name}?`)) return;
    }

    setAssigningUid(user.uid);
    setError("");
    setNotice("");
    try {
      await updateDoc(doc(db, "users", user.uid), {
        role: "admin",
        shopId: selectedShop.id,
      });
      setUsers((current) => current.map((item) => (
        item.uid === user.uid ? { ...item, role: "admin", shopId: selectedShop.id } : item
      )));
      setNotice(`${getUserLabel(user)} is now an admin at ${selectedShop.name}.`);
    } catch (assignmentError) {
      console.error("Unable to assign shop admin:", assignmentError);
      setError(`Could not assign this admin (${assignmentError.code || "unknown error"}).`);
    } finally {
      setAssigningUid("");
    }
  };

  const removeAdmin = async (user) => {
    if (!selectedShop || selectedShopClosing) return;
    if (!window.confirm(`Remove ${getUserLabel(user)} from ${selectedShop.name}? They will become a customer.`)) return;

    setAssigningUid(user.uid);
    setError("");
    setNotice("");
    try {
      await updateDoc(doc(db, "users", user.uid), {
        role: "customer",
        shopId: deleteField(),
      });
      setUsers((current) => current.map((item) => {
        if (item.uid !== user.uid) return item;
        const remaining = { ...item };
        delete remaining.shopId;
        return { ...remaining, role: "customer" };
      }));
      setNotice(`${getUserLabel(user)} was removed from ${selectedShop.name}.`);
    } catch (assignmentError) {
      console.error("Unable to remove shop admin:", assignmentError);
      setError(`Could not remove this admin (${assignmentError.code || "unknown error"}).`);
    } finally {
      setAssigningUid("");
    }
  };

  return (
    <section className="shops-page">
      <header className="shops-page-header">
        <div>
          <p className="shops-eyebrow">Administration</p>
          <h1>Shops</h1>
          <p>Create shops, configure access, and assign shop admins.</p>
        </div>
        <button type="button" className="shops-primary-button" onClick={startNewShop}>
          <FiPlus /> New shop
        </button>
      </header>

      {error && <p className="shops-message shops-error" role="alert">{error}</p>}
      {notice && <p className="shops-message shops-success" role="status">{notice}</p>}

      {loading ? (
        <p className="shops-loading">Loading shops…</p>
      ) : (
        <div className="shops-layout">
          <section className="shops-panel">
            <h2>Shop list</h2>
            {shops.length === 0 ? (
              <p className="shops-empty">No shops yet. Create the main shop to begin.</p>
            ) : (
              <div className="shops-list">
                {shops.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`shops-list-item ${selectedShopId === item.id ? "selected" : ""}`}
                    onClick={() => {
                      setSelectedShopId(item.id);
                      editShop(item);
                    }}
                  >
                    <span className="shops-list-name">{item.name}</span>
                    <span className="shops-list-meta">
                      {item.isMain ? "Main · " : ""}
                      {item.status === "closing" ? "Closing" : item.active ? "Active" : "Inactive"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <div className="shops-main-column">
            {isSuperAdmin(actor?.profile) && <ReconcileStockTotals />}
            <form className="shops-panel shops-form" onSubmit={saveShop}>
              <div className="shops-panel-heading">
                <h2>{editingShopId ? "Shop settings" : "Create shop"}</h2>
                {editingShopId && (
                  <button type="button" className="shops-text-button" onClick={startNewShop}>
                    <FiPlus /> New shop
                  </button>
                )}
              </div>
              {selectedShopClosing && (
                <p className="shops-message shops-error" role="status">
                  This shop is locked while its deletion is in progress. Resume it below.
                </p>
              )}

              <label className="shops-field">
                <span>Shop name</span>
                <input
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  maxLength={100}
                  required
                />
              </label>

              <div className="shops-checkbox-grid">
                <label><input type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} /> Active</label>
                <label><input type="checkbox" checked={form.isMain} onChange={(event) => setForm((current) => ({ ...current, isMain: event.target.checked }))} /> Main shop</label>
              </div>

              <fieldset className="shops-permissions">
                <legend>Page permissions</legend>
                {[
                  ["dashboard", "Dashboard"],
                  ["offers", "Offers"],
                  ["customers", "Customers"],
                  ["orders", "Orders"],
                ].map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={form.permissions[key] === true}
                      onChange={(event) => updatePermission(key, event.target.checked)}
                    />
                    {label}
                  </label>
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={form.permissions.products.editStock === true}
                    onChange={(event) => updateProductPermission("editStock", event.target.checked)}
                  />
                  Products: edit stock
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={form.permissions.products.editProduct === true}
                    onChange={(event) => updateProductPermission("editProduct", event.target.checked)}
                  />
                  Products: edit details
                </label>
              </fieldset>

              <button type="submit" className="shops-primary-button" disabled={saving || selectedShopClosing}>
                {saving ? "Saving…" : editingShopId ? "Save changes" : "Create shop"}
              </button>
            </form>

            {selectedShop && (
              <section className="shops-panel">
                <div className="shops-panel-heading">
                  <div>
                    <h2>Admins · {selectedShop.name}</h2>
                    <p>Assignments change only the user’s role and shopId.</p>
                  </div>
                  <button type="button" className="shops-text-button" onClick={() => editShop(selectedShop)}>
                    <FiEdit /> Edit shop
                  </button>
                </div>

                {assignedAdmins.length === 0 ? (
                  <p className="shops-empty">No admins assigned to this shop.</p>
                ) : (
                  <ul className="shops-admin-list">
                    {assignedAdmins.map((user) => (
                      <li key={user.uid}>
                        <span>
                          <strong>{getUserLabel(user)}</strong>
                          <small>{user.email || user.phone || user.uid}</small>
                        </span>
                        <button
                          type="button"
                          className="shops-danger-button"
                          disabled={selectedShopClosing || assigningUid === user.uid}
                          onClick={() => removeAdmin(user)}
                        >
                          {assigningUid === user.uid ? "Saving…" : "Remove"}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <label className="shops-field shops-search">
                  <span>Find a user by name, email, or phone</span>
                  <span className="shops-search-control">
                    <FiSearch />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} />
                  </span>
                </label>

                <ul className="shops-user-results">
                  {visibleUsers.slice(0, 30).map((user) => {
                    const assignedHere = user.role === "admin" && user.shopId === selectedShop.id;
                    const assignedElsewhere = user.role === "admin" && user.shopId && !assignedHere;
                    return (
                      <li key={user.uid}>
                        <span>
                          <strong>{getUserLabel(user)}</strong>
                          <small>
                            {user.email || user.phone || user.uid}
                            {assignedElsewhere ? ` · ${shops.find((item) => item.id === user.shopId)?.name || "Assigned elsewhere"}` : ""}
                          </small>
                        </span>
                        <button
                          type="button"
                          className="shops-text-button"
                          disabled={selectedShopClosing || assignedHere || assigningUid === user.uid}
                          onClick={() => assignAdmin(user)}
                        >
                          {assignedHere ? "Assigned" : assigningUid === user.uid ? "Saving…" : "Assign"}
                        </button>
                      </li>
                    );
                  })}
                  {visibleUsers.length === 0 && <li className="shops-empty">No matching users.</li>}
                  {visibleUsers.length > 30 && <li className="shops-result-note">Showing the first 30 matches. Refine your search.</li>}
                </ul>
                <ShopDeletionManager
                  shop={selectedShop}
                  shops={shops}
                  assignedAdmins={assignedAdmins}
                  actor={actor}
                  onShopDeleted={loadData}
                />
              </section>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default Shops;
