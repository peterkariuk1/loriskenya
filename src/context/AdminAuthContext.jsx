import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "../../firebase/firebaseConfig.js";
import { ROLES } from "../utils/adminAccess.js";
import { AdminAuthContext } from "./adminAuth.js";

export function AdminAuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let generation = 0;
    let userUnsubscribe = null;
    let shopUnsubscribe = null;
    let activeShopId = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (nextFirebaseUser) => {
      generation += 1;
      const currentGeneration = generation;
      userUnsubscribe?.();
      shopUnsubscribe?.();
      userUnsubscribe = null;
      shopUnsubscribe = null;
      activeShopId = null;

      setFirebaseUser(nextFirebaseUser);
      setProfile(null);
      setShop(null);
      setError("");
      setLoading(Boolean(nextFirebaseUser));

      if (!nextFirebaseUser) {
        setLoading(false);
        return;
      }

      userUnsubscribe = onSnapshot(
        doc(db, "users", nextFirebaseUser.uid),
        (snapshot) => {
          if (currentGeneration !== generation) return;

          const nextProfile = snapshot.exists()
            ? { ...snapshot.data(), uid: nextFirebaseUser.uid }
            : null;
          setProfile(nextProfile);

          const nextShopId = nextProfile?.role === ROLES.ADMIN
            && typeof nextProfile.shopId === "string"
            && nextProfile.shopId.length > 0
            ? nextProfile.shopId
            : null;

          if (!nextShopId) {
            shopUnsubscribe?.();
            shopUnsubscribe = null;
            activeShopId = null;
            setShop(null);
            setLoading(false);
            return;
          }

          if (activeShopId === nextShopId && shopUnsubscribe) return;

          shopUnsubscribe?.();
          activeShopId = nextShopId;
          setShop(null);
          setLoading(true);
          shopUnsubscribe = onSnapshot(
            doc(db, "shops", nextShopId),
            (shopSnapshot) => {
              if (currentGeneration !== generation || activeShopId !== nextShopId) return;
              setShop(shopSnapshot.exists()
                ? { ...shopSnapshot.data(), id: shopSnapshot.id }
                : null);
              setLoading(false);
            },
            (shopError) => {
              if (currentGeneration !== generation || activeShopId !== nextShopId) return;
              console.error("Unable to load the assigned shop:", shopError);
              setShop(null);
              setError("Failed to load your shop permissions. Please try again.");
              setLoading(false);
            }
          );
        },
        (profileError) => {
          if (currentGeneration !== generation) return;
          console.error("Unable to load the signed-in user's profile:", profileError);
          setProfile(null);
          setShop(null);
          setError("Failed to verify your account permissions. Please try again.");
          setLoading(false);
        }
      );
    });

    return () => {
      generation += 1;
      unsubscribeAuth();
      userUnsubscribe?.();
      shopUnsubscribe?.();
    };
  }, []);

  return (
    <AdminAuthContext.Provider value={{ firebaseUser, profile, shop, loading, error }}>
      {children}
    </AdminAuthContext.Provider>
  );
}
