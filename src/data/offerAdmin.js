import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../../firebase/firebaseConfig.js";

/**
 * Creates or updates an offer. When `data.showInBanner` is true, the offer becomes the one
 * banner offer: in the same transaction every other offer with the banner on is switched off
 * (only that field changes) and this offer gets `bannerSelectedAt`.
 *
 * Returns { id, clearedIds } so the admin list can update without re-reading.
 */
export const saveOffer = async ({ id = null, data }) => {
  const isNew = !id;
  const ref = isNew ? doc(collection(db, "offers")) : doc(db, "offers", id);

  if (!data.showInBanner) {
    if (isNew) await setDoc(ref, data);
    else await updateDoc(ref, data);
    return { id: ref.id, clearedIds: [] };
  }

  // Transactions can't run queries, so find the current banner offers first, then re-read
  // each inside the transaction; Firestore retries if any of them changes meanwhile.
  const current = await getDocs(query(collection(db, "offers"), where("showInBanner", "==", true)));
  const clearedIds = await runTransaction(db, async (transaction) => {
    const others = current.docs.filter((item) => item.id !== ref.id).map((item) => item.ref);
    const snapshots = await Promise.all(others.map((otherRef) => transaction.get(otherRef)));
    if (!isNew && !(await transaction.get(ref)).exists()) throw new Error("This offer has been deleted.");

    const cleared = [];
    snapshots.forEach((snapshot) => {
      if (snapshot.exists() && snapshot.data().showInBanner === true) {
        transaction.update(snapshot.ref, { showInBanner: false });
        cleared.push(snapshot.id);
      }
    });
    const payload = { ...data, showInBanner: true, bannerSelectedAt: serverTimestamp() };
    if (isNew) transaction.set(ref, payload);
    else transaction.update(ref, payload);
    return cleared;
  });
  return { id: ref.id, clearedIds };
};
