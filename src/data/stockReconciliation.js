import { collection, getDocs } from "firebase/firestore";
import { db } from "../../firebase/firebaseConfig.js";
import { planStockReconciliation } from "../utils/stockAggregate.js";
import { writeStockReconciliationBatch } from "./stockService.js";

export const RECONCILE_PRODUCTS_PER_BATCH = 400;

export async function loadStockReconciliation() {
  const [productSnapshot, stockSnapshot] = await Promise.all([
    getDocs(collection(db, "products")),
    getDocs(collection(db, "shop_stock")),
  ]);
  const products = productSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
  const stockRows = stockSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
  return {
    products,
    stockRows,
    plan: planStockReconciliation(products, stockRows, RECONCILE_PRODUCTS_PER_BATCH),
  };
}

export { writeStockReconciliationBatch };
