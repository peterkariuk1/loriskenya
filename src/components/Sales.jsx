import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  FiCheckCircle,
  FiMinus,
  FiPlus,
  FiSearch,
  FiShoppingCart,
  FiTrash2,
  FiMessageCircle
} from "react-icons/fi";
import { FaWhatsapp } from "react-icons/fa";
import { BsCashCoin } from "react-icons/bs";
import { MdOutlineSendToMobile } from "react-icons/md";
import { FaCreditCard } from "react-icons/fa";




import { db, auth } from "../../firebase/firebaseConfig";
import { getStockQuantity } from "../utils/inventory";
import { buildInventoryViewProducts } from "../utils/shopInventory.js";
import { invalidateProducts } from "../data/productStore.js";
import { applySaleInTransaction, MAX_POS_DISTINCT_PRODUCTS_PER_TRANSACTION } from "../data/stockService.js";
import { isValidLocalKenyanPhone, normalizeKenyanPhone, toWhatsAppPhone } from "../utils/phone";
import { formatReceiptItems, getReceiptGreeting, getReceiptOfferLine, getSaleDiscountAmount } from "../utils/receipt.js";
import { invalidateOffers, loadOffers, useOffersLoaded, useStorefrontOffers } from "../data/offerStore.js";
import { getEligibleProducts } from "../offers/offerModel.js";
import { buildSaleItems, getPosStockIssue, getPosTotals, posFreeKey, priceSale, summarizeOffers, unitsByProduct } from "../offers/posSale.js";
import FreeItemPicker from "./FreeItemPicker.jsx";
import { isSuperAdmin } from "../utils/adminAccess.js";
import "../styles/offerCards.css";
import { REVIEW_URL } from "../utils/reviewConfig.js";
import { shouldIncludeReviewLink } from "../utils/reviewLink.js";
import RequestState from "./RequestState.js";
import StockConfirmDialog from "./StockConfirmDialog.jsx";
import { buildStockChangeSummary } from "../utils/stockConfirmation.js";
import "../styles/sales.css";

const paymentMethods = [
  { value: "cash", label: "Cash", icon: <BsCashCoin /> },
  { value: "mpesa", label: "M-PESA", icon: <MdOutlineSendToMobile /> },
  { value: "card", label: "Card", icon: <FaCreditCard /> },
];

const getStock = getStockQuantity;

const formatPrice = (value) => `KSh ${Number(value || 0).toLocaleString()}`;

const createReceiptMessage = (sale, includeReviewLink = false) => {
  const items = formatReceiptItems(sale);
  const discount = getSaleDiscountAmount(sale);
  const discountLine = `${getReceiptOfferLine(sale)}${discount > 0 ? `\nDiscount: ${formatPrice(discount)}` : ""}`;
  const reviewLine = includeReviewLink
    ? `\n\nEnjoyed shopping with us? Rate us here: ${REVIEW_URL}`
    : "";
  return `${getReceiptGreeting(sale.customerName)} thank you for shopping with Loris Kenya! Your receipt ${sale.receiptNumber} is ready.\n\nItems: ${items}${discountLine}\nTotal: ${formatPrice(sale.total)}\n\nWe appreciate your support.${reviewLine}`;
};

function Sales({ actor }) {
  const [products, setProducts] = useState([]);
  const [stockRows, setStockRows] = useState([]);
  const [shops, setShops] = useState([]);
  const [selectedShopId, setSelectedShopId] = useState(actor?.shop?.id || "");
  const [customers, setCustomers] = useState([]);
  const [cart, setCart] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [phone, setPhone] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [whatsappReceipt, setWhatsappReceipt] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [stockConfirmation, setStockConfirmation] = useState(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState(null);
  const [customerLookupError, setCustomerLookupError] = useState(null);
  const [message, setMessage] = useState(null);
  const [lastSale, setLastSale] = useState(null);
  const salesPageRef = useRef(null);
  const saleOperationRef = useRef(null);
  const superAdmin = isSuperAdmin(actor?.profile);
  const canManageCustomers = superAdmin || actor?.shop?.permissions?.customers === true;
  const inventoryActor = useMemo(() => ({
    profile: actor?.profile,
    shop: actor?.shop,
  }), [actor?.profile, actor?.shop]);

  // Offers: loaded fresh when the POS opens (shared offer cache), re-checked on Complete Sale.
  const offers = useStorefrontOffers();
  const offersLoaded = useOffersLoaded();
  useEffect(() => {
    invalidateOffers();
    loadOffers();
  }, []);

  const loadData = useCallback(async (requestedShopId = "") => {
    setDataLoading(true);
    setDataError(null);
    setCustomerLookupError(null);
    try {
      let nextShops = [];
      if (superAdmin) {
        const shopsSnapshot = await getDocs(query(
          collection(db, "shops"),
          where("active", "==", true),
        ));
        nextShops = shopsSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
        setShops(nextShops);
      } else if (actor?.shop) {
        nextShops = [actor.shop];
      }

      const shopId = requestedShopId
        || actor?.shop?.id
        || (superAdmin ? nextShops.find((shop) => shop.isMain)?.id || nextShops[0]?.id : "");
      const [productSnapshot, customerSnapshot, stockSnapshot] = await Promise.all([
        getDocs(query(collection(db, "products"), orderBy("name"))).catch((error) => {
          console.error('[POSData] products query failed', {
            collection: 'products', orderBy: { field: 'name', direction: 'asc' },
            code: error?.code || 'unknown-error', message: error?.message || String(error),
          });
          throw error;
        }),
        shopId && canManageCustomers
          ? getDocs(query(collection(db, "pos_customers"), where("shopId", "==", shopId)))
            .then((snapshot) => ({ snapshot, error: null }))
            .catch((error) => ({ snapshot: null, error }))
          : Promise.resolve({ snapshot: null, error: null }),
        shopId
          ? getDocs(query(collection(db, "shop_stock"), where("shopId", "==", shopId))).catch((error) => {
            console.error('[POSData] shop stock query failed', {
              collection: 'shop_stock', shopId, filters: { shopId },
              code: error?.code || 'unknown-error', message: error?.message || String(error),
            });
            throw error;
          })
          : Promise.resolve(null),
      ]);
      if (customerSnapshot.error) {
        console.error('[POSData] customer list query failed', {
          collection: 'pos_customers', shopId, customerPermission: canManageCustomers,
          filters: { shopId },
          code: customerSnapshot.error?.code || 'unknown-error',
          message: customerSnapshot.error?.message || String(customerSnapshot.error),
        });
        setCustomers([]);
        setCustomerLookupError(customerSnapshot.error);
      } else {
        setCustomerLookupError(null);
      }
      const rawProducts = productSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      const nextStockRows = stockSnapshot?.docs.map((item) => ({ id: item.id, ...item.data() })) || [];
      setProducts(buildInventoryViewProducts(rawProducts, nextStockRows, {
        actor: inventoryActor,
        selectedShopId: shopId,
      }));
      setStockRows(nextStockRows);
      setSelectedShopId(shopId);
      setCustomers(customerSnapshot.snapshot?.docs.map((item) => {
        const data = item.data();
        const [firstName = "", ...nameParts] = String(data.name || "").trim().split(/\s+/);
        return {
          id: item.id,
          ...data,
          firstName,
          secondName: nameParts.join(" "),
          whatsappNumber: data.phone || "",
        };
      }) || []);
    } catch (error) {
      console.error("Unable to load POS data:", {
        shopId: requestedShopId || actor?.shop?.id || null,
        actorRole: actor?.profile?.role || null,
        customerPermission: actor?.shop?.permissions?.customers === true,
        stockPermission: actor?.shop?.permissions?.products?.editStock === true,
        code: error?.code || 'unknown-error',
        message: error?.message || String(error),
      });
      setDataError(error);
    } finally {
      setDataLoading(false);
    }
  }, [actor?.shop, canManageCustomers, inventoryActor, superAdmin]);

  useEffect(() => {
    loadData("");
  }, [loadData]);

  const categories = useMemo(
    () => ["all", ...new Set(products.map((product) => product.category).filter(Boolean))],
    [products]
  );

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = category === "all" || product.category === category;
      const matchesSearch = !term || [product.name, product.category, product.sku, product.barcode]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
      return matchesCategory && matchesSearch;
    });
  }, [products, search, category]);

  const visibleProducts = filteredProducts.slice(0, 8);

  const matchingCustomers = useMemo(() => {
    const term = phone.trim().toLowerCase();
    if (!term) return [];
    return customers.filter((customer) => [customer.whatsappNumber, customer.phone, customer.firstName, customer.secondName]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(term)))
      .slice(0, 5);
  }, [customers, phone]);

  // Offers first (shared pricing module), then the cash discount on the offer-adjusted total.
  const productsById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const pricing = useMemo(() => priceSale(cart, productsById, offers), [cart, productsById, offers]);
  const { subtotal, discountError, total, regularSubtotal, offerSavings } = getPosTotals(pricing, discountAmount);
  const units = unitsByProduct(pricing);
  const unitsOf = (productId) => units.get(productId)?.quantity || 0;
  const stockOf = (productId) => getStock(productsById.get(productId));
  const stockIssue = getPosStockIssue(units, stockRows, selectedShopId);
  const stockIssues = stockIssue ? [stockIssue] : [];

  // Free picks whose offer no longer applies (bought item removed, offer ended) leave the sale.
  useEffect(() => {
    if (!offersLoaded || !pricing.rejectedFreeChoices.length) return;
    setCart((current) => current.map((item) => {
      const reject = pricing.rejectedFreeChoices.find((entry) => entry.key === item.key);
      if (!reject) return item;
      return reject.reason === "not_entitled" ? { ...item, quantity: item.quantity - reject.quantity } : { ...item, quantity: 0 };
    }).filter((item) => item.quantity > 0));
  }, [offersLoaded, pricing]);

  const addProduct = (product) => {
    const stock = getStock(product);
    if (stock < 1) {
      setMessage({ type: "error", text: `${product.name} has no confirmed stock quantity.` });
      return;
    }
    // Free units count against stock too.
    if (unitsOf(product.id) >= stock) {
      setMessage({ type: "error", text: `No more ${product.name} in stock (free items included).` });
      return;
    }
    setCart((current) => {
      const existing = current.find((item) => item.key === product.id);
      if (existing) {
        return current.map((item) => item.key === product.id
          ? { ...item, quantity: item.quantity + 1 }
          : item);
      }
      return [...current, { key: product.id, id: product.id, name: product.name, price: Number(product.price) || 0, quantity: 1, stock }];
    });
  };

  const changeQuantity = (key, delta) => {
    setCart((current) => current.map((item) => {
      if (item.key !== key) return item;
      return { ...item, quantity: Math.min(item.stock, item.quantity + delta) };
    }).filter((item) => item.quantity > 0));
  };

  const removeLine = (key) => setCart((current) => current.filter((item) => item.key !== key));

  // Cashier picks the free item for "any product in this offer" deals.
  const addFreePick = (product, offerId, quantity) => {
    const key = posFreeKey(product.id, offerId);
    setCart((current) => (current.some((item) => item.key === key)
      ? current.map((item) => (item.key === key ? { ...item, quantity: item.quantity + quantity } : item))
      : [...current, { key, id: product.id, name: product.name, price: Number(product.price) || 0, quantity, stock: getStock(product), freeFor: offerId }]));
  };

  const selectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setPhone(normalizeKenyanPhone(customer.whatsappNumber || customer.phone || "") || "");
  };

  const registerCustomer = async () => {
    if (!canManageCustomers) {
      setMessage({ type: "error", text: "Your shop does not have permission to manage customer records." });
      return;
    }
    const normalizedPhone = normalizeKenyanPhone(phone, { allowInternational: false });
    if (!normalizedPhone) {
      setMessage({ type: "error", text: "Use exactly 10 digits starting with 07 or 01. Other formats are not accepted." });
      return;
    }
    const [firstName = "", ...rest] = newCustomerName.trim().split(/\s+/);
    try {
      const shop = shops.find((item) => item.id === selectedShopId) || actor?.shop;
      const creatorId = auth.currentUser?.uid;
      if (!selectedShopId || !shop || !creatorId) {
        throw new Error("Choose a shop and verify your sign-in before registering a customer.");
      }
      const customerRef = doc(db, "pos_customers", `${selectedShopId}__${normalizedPhone}`);
      const existingCustomer = await getDoc(customerRef);
      const name = [firstName, ...rest].filter(Boolean).join(" ") || "POS customer";
      if (existingCustomer.exists()) {
        await updateDoc(customerRef, { name, updatedAt: serverTimestamp() });
      } else {
        await setDoc(customerRef, {
          shopId: selectedShopId,
          shopName: shop.name || "Unnamed shop",
          name,
          phone: normalizedPhone,
          createdBy: creatorId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const customer = {
        id: customerRef.id,
        shopId: selectedShopId,
        name,
        firstName,
        secondName: rest.join(" "),
        phone: normalizedPhone,
        whatsappNumber: normalizedPhone,
      };
      setCustomers((current) => [...current.filter((item) => item.id !== customer.id), customer]);
      setSelectedCustomer(customer);
      setNewCustomerName("");
      setMessage({ type: "success", text: "Customer registered and selected." });
    } catch (error) {
      console.error("Unable to register POS customer:", {
        shopId: selectedShopId,
        customerPath: selectedShopId ? `pos_customers/${selectedShopId}__${normalizedPhone}` : null,
        actorRole: actor?.profile?.role || null,
        customerPermission: actor?.shop?.permissions?.customers === true,
        code: error?.code || 'unknown-error',
        message: error?.message || String(error),
      });
      setMessage({
        type: "error",
        text: `Customer could not be registered (${error?.code || 'unknown-error'}).`,
      });
    }
  };

  const openSaleConfirmation = () => {
    if (!cart.length || processing) return;
    if (discountError) {
      setMessage({ type: "error", text: discountError });
      return;
    }
    if (stockIssues.length) {
      setMessage({ type: "error", text: `Not enough stock for ${stockIssues[0].name} (free items included).` });
      return;
    }
    if (phone && !isValidLocalKenyanPhone(phone)) {
      setMessage({ type: "error", text: "Use exactly 10 digits starting with 07 or 01. Other formats are not accepted." });
      return;
    }
    const shop = shops.find((item) => item.id === selectedShopId) || actor?.shop;
    if (!selectedShopId || !shop) {
      setMessage({ type: "error", text: "Choose an active shop before completing a sale." });
      return;
    }
    const saleRef = doc(collection(db, "orders"));
    const productIds = [...new Set(cart.map((item) => item.id))];
    saleOperationRef.current = {
      saleRef,
      receiptNumber: `POS-${Date.now()}`,
      movementRefs: new Map(productIds.map((id) => [id, doc(collection(db, "stock_movements"))])),
    };
    const changes = [...unitsByProduct(pricing).values()].map((entry) => {
      const currentQuantity = stockRows.find((row) => row.productId === entry.productId
        && row.shopId === selectedShopId)?.quantity || 0;
      const product = productsById.get(entry.productId);
      return {
        productId: entry.productId,
        productName: entry.name,
        productImage: product?.image || product?.imageUrl || product?.img || "",
        shopName: shop.name || "Unnamed shop",
        before: currentQuantity,
        after: currentQuantity - entry.quantity,
      };
    });
    setStockConfirmation(buildStockChangeSummary({
      type: "sale",
      title: `Complete POS sale at ${shop.name || "Unnamed shop"}`,
      changes,
      note: "POS sale",
      actorName: actor?.firebaseUser?.displayName
        || actor?.profile?.name
        || actor?.profile?.email
        || auth.currentUser?.email
        || "Cashier",
    }));
  };

  const completeSale = async () => {
    if (!cart.length || processing) return;
    const normalizedPhone = normalizeKenyanPhone(phone, { allowInternational: false });
    const cashierId = auth.currentUser?.uid;
    if (!cashierId) {
      throw new Error("Your sign-in session could not be verified. Sign in again.");
    }
    setProcessing(true);
    setMessage(null);
    try {
      const operation = saleOperationRef.current;
      if (!operation) throw new Error("The stock confirmation has expired. Review the sale again.");
      const { saleRef, receiptNumber, movementRefs } = operation;
      // Re-check offers so one that was just paused, edited or ended is not applied.
      invalidateOffers();
      const freshOffers = await loadOffers();
      const productIds = [...new Set(cart.map((item) => item.id))];
      const selectedShop = shops.find((shop) => shop.id === selectedShopId) || actor?.shop;
      if (!selectedShopId || !selectedShop) throw new Error("Choose an active shop before completing a sale.");
      const productRefs = new Map(productIds.map((id) => [id, doc(db, "products", id)]));
      const stockRefs = new Map(productIds.map((id) => [
        id,
        doc(db, "shop_stock", `${selectedShopId}__${id}`),
      ]));

      // One transaction: re-read products, re-price, check stock for every unit handed over
      // (paid, free and bundled), reduce stock and record the sale. Nothing is written on failure.
      const saleData = await runTransaction(db, async (transaction) => {
        const [productSnapshots, stockSnapshots] = await Promise.all([
          Promise.all(productIds.map((id) => transaction.get(productRefs.get(id)))),
          Promise.all(productIds.map((id) => transaction.get(stockRefs.get(id)))),
        ]);
        const freshProducts = new Map();
        productSnapshots.forEach((snapshot, index) => {
          if (!snapshot.exists()) {
            const name = cart.find((item) => item.id === productIds[index])?.name || "A product";
            throw new Error(`${name} no longer exists.`);
          }
          freshProducts.set(snapshot.id, { id: snapshot.id, ...snapshot.data() });
        });
        const freshStockRows = stockSnapshots.flatMap((snapshot) => (
          snapshot.exists()
            ? [{ id: snapshot.id, ...snapshot.data() }]
            : []
        ));
        const reviewedQuantities = new Map(
          (stockConfirmation?.changes || []).map((change) => [change.productId, change.before]),
        );
        for (const productId of productIds) {
          const currentQuantity = freshStockRows.find((stock) => stock.productId === productId)?.quantity || 0;
          if (reviewedQuantities.get(productId) !== currentQuantity) {
            throw new Error("Shop stock changed after review. Reload POS data and review the sale again.");
          }
        }
        const freshInventory = buildInventoryViewProducts([...freshProducts.values()], freshStockRows, {
          actor: inventoryActor,
          selectedShopId,
        });
        const freshInventoryById = new Map(freshInventory.map((product) => [product.id, product]));

        const finalPricing = priceSale(cart, freshInventoryById, freshOffers, new Date());
        if (finalPricing.total !== pricing.total || finalPricing.totalSaved !== pricing.totalSaved || finalPricing.rejectedFreeChoices.length) {
          throw new Error("Prices or offers changed while this sale was open. Check the updated cart and complete the sale again.");
        }
        const finalTotals = getPosTotals(finalPricing, discountAmount);
        if (finalTotals.discountError) throw new Error(finalTotals.discountError);

        const finalUnits = [...unitsByProduct(finalPricing).values()];
        if (finalUnits.length > MAX_POS_DISTINCT_PRODUCTS_PER_TRANSACTION) {
          throw new Error(`A sale can include at most ${MAX_POS_DISTINCT_PRODUCTS_PER_TRANSACTION} distinct products under the Firestore rules access-call limit.`);
        }
        const stockIssue = getPosStockIssue(finalUnits, freshStockRows, selectedShopId);
        if (stockIssue) {
          throw new Error(
            `Not enough stock for ${stockIssue.name}: ${stockIssue.quantity} needed `
            + `(free items included), ${stockIssue.available} available.`
          );
        }
        const stockLines = Object.fromEntries(finalUnits.map((entry) => [entry.productId, entry.quantity]));
        finalUnits.forEach((entry) => {
          const stockBefore = freshStockRows.find((stock) => stock.productId === entry.productId)?.quantity || 0;
          const stockAfter = stockBefore - entry.quantity;
          const timestamp = serverTimestamp();
          const productIndex = productIds.indexOf(entry.productId);
          const stockPlan = applySaleInTransaction(transaction, {
            productRef: productRefs.get(entry.productId),
            stockRef: stockRefs.get(entry.productId),
            productSnapshot: productSnapshots[productIndex],
            stockSnapshot: stockSnapshots[productIndex],
            productId: entry.productId,
            shopId: selectedShopId,
            quantity: entry.quantity,
            operationId: saleRef.id,
            uid: cashierId,
            timestamp,
          });
          const productTotalBefore = stockPlan.previousProductTotal;
          const productTotalAfter = stockPlan.nextProductTotal;
          transaction.set(movementRefs.get(entry.productId), {
            shopId: selectedShopId,
            shopName: selectedShop.name || "Unnamed shop",
            productId: entry.productId,
            productName: entry.name,
            change: -entry.quantity,
            previousQty: stockBefore,
            newQty: stockAfter,
            productTotalBefore,
            productTotalAfter,
            type: "sale",
            note: `POS sale ${receiptNumber}`,
            createdBy: cashierId,
            createdAt: timestamp,
            operationId: saleRef.id,
          });
        });

        const data = {
          receiptNumber,
          orderMethod: "pos",
          shopId: selectedShopId,
          shopName: selectedShop.name || "Unnamed shop",
          stockLines,
          items: buildSaleItems(finalPricing),
          regularSubtotal: finalTotals.regularSubtotal,
          offerSavings: finalTotals.offerSavings,
          offersApplied: summarizeOffers(finalPricing),
          subtotal: finalTotals.subtotal,
          discount: finalTotals.discount,
          discountType: "amount",
          total: finalTotals.total,
          paymentMethod,
          paymentStatus: "confirmed",
          customerId: selectedCustomer?.id || null,
          customerName: selectedCustomer ? `${selectedCustomer.firstName || ""} ${selectedCustomer.secondName || selectedCustomer.lastName || ""}`.trim() : "Walk-in",
          customerPhone: normalizedPhone || null,
          whatsappReceiptRequested: whatsappReceipt,
          cashierId,
          createdAt: serverTimestamp(),
        };
        transaction.set(saleRef, data);
        return data;
      });
      invalidateProducts();
      const sale = { ...saleData, id: saleRef.id };
      setCart([]);
      setPhone("");
      setSelectedCustomer(null);
      setNewCustomerName("");
      setDiscountAmount("");
      setSearch("");
      setCategory("all");
      setLastSale(sale);
      setMessage({ type: "success", text: `${sale.receiptNumber} completed successfully.` });
      requestAnimationFrame(() => {
        salesPageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      await loadData(selectedShopId);
      return `${sale.receiptNumber} completed successfully. Shop stock was refreshed.`;
    } catch (error) {
      console.error("Unable to complete POS sale:", error);
      setMessage({ type: "error", text: error.message || "Sale could not be completed." });
      // Show the latest prices and stock so the cashier can review and retry.
      await loadData(selectedShopId);
      throw error;
    } finally {
      setProcessing(false);
    }
  };

  const openWhatsApp = async () => {
    if (!lastSale?.customerPhone) return;
    const whatsappPhone = toWhatsAppPhone(lastSale.customerPhone);
    if (!whatsappPhone) return;
    let includeReviewLink = lastSale.reviewLinkIncluded === true;
    if (!includeReviewLink) {
      includeReviewLink = await shouldIncludeReviewLink(lastSale);
      if (includeReviewLink) {
        setLastSale((current) => current ? { ...current, reviewLinkIncluded: true } : current);
      }
    }
    window.open(`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(createReceiptMessage(lastSale, includeReviewLink))}`, "_blank", "noopener,noreferrer");
  };

  const handlePhoneChange = (event) => {
    const nextValue = event.target.value;
    if (!/^\d*$/.test(nextValue) || nextValue.length > 10) {
      setMessage({ type: "error", text: "Use only digits, up to 10 characters, starting with 07 or 01." });
      return;
    }
    if (nextValue && nextValue[0] !== "0") {
      setMessage({ type: "error", text: "Kenyan numbers must start with 07 or 01." });
      return;
    }
    if (nextValue.length > 1 && !["1", "7"].includes(nextValue[1])) {
      setMessage({ type: "error", text: "Kenyan numbers must start with 07 or 01." });
      return;
    }
    setPhone(nextValue);
    setSelectedCustomer(null);
    if (nextValue && nextValue.length === 10 && !isValidLocalKenyanPhone(nextValue)) {
      setMessage({ type: "error", text: "The number must be 10 digits and start with 07 or 01." });
    }
  };

  return (
    <div className="sales-page" ref={salesPageRef}>
      <div className="sales-header">
        <div><h2>Sales / POS</h2><p>Process an in-store sale and keep inventory accurate.</p></div>
        <div className={`receipt-toggle-card ${whatsappReceipt ? "enabled" : ""}`}>
          <div>
            <FaWhatsapp />
            <strong>WhatsApp Receipt</strong>
            <small>{whatsappReceipt ? "ON" : "OFF"}</small>
          </div>
          <label className="receipt-toggle-switch">
            <input type="checkbox" checked={whatsappReceipt} onChange={(event) => setWhatsappReceipt(event.target.checked)} />
            <span aria-hidden="true" />
          </label>
        </div>
      </div>
      {message && <div className={`sales-message ${message.type}`}>{message.text}</div>}
      {lastSale && (
        <div className="sale-success">
          <FiCheckCircle /><span>{lastSale.receiptNumber} · {formatPrice(lastSale.total)}</span>
          {whatsappReceipt && lastSale.customerPhone && <button type="button" onClick={openWhatsApp}>Open WhatsApp Receipt</button>}
          <button type="button" onClick={() => setLastSale(null)}>Dismiss</button>
        </div>
      )}
      <div className="sales-layout">
        <section className="sales-products">
          <div className="sales-toolbar">
            {superAdmin && (
              <label className="sales-shop-scope">
                <span>Sale shop</span>
                <select
                  value={selectedShopId}
                  onChange={(event) => {
                    setMessage(null);
                    loadData(event.target.value).catch((error) => {
                      console.error("Unable to load selected-shop POS stock:", error);
                      setMessage({ type: "error", text: `Could not change the POS shop (${error.code || error.message || "unknown error"}).` });
                    });
                  }}
                  disabled={processing}
                >
                  {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
                </select>
              </label>
            )}
            <div className="sales-search"><FiSearch /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, SKU or barcode" /></div>
            <div className="sales-categories">{categories.map((item) => <button type="button" className={category === item ? "active" : ""} key={item} onClick={() => setCategory(item)}>{item === "all" ? "All" : item}</button>)}</div>
          </div>
          <div className="sales-product-grid">
            {dataError || dataLoading || products.length === 0 || visibleProducts.length === 0 ? (
              <RequestState
                loading={dataLoading}
                error={dataError}
                isEmpty={!dataLoading && !dataError}
                resource="POS products, stock, and customers"
                loadingMessage="Loading products and this shop's stock..."
                emptyMessage={products.length === 0 ? "No products are available for sale." : "No products match this search."}
                onRetry={() => loadData(selectedShopId)}
              />
            ) : visibleProducts.map((product) => {
              const stock = getStock(product);
              return <button type="button" className="sales-product-card" key={product.id} onClick={() => addProduct(product)} disabled={stock < 1}>
                <span className="sales-product-image">{product.image ? <img src={product.image} alt="" /> : "No image"}</span>
                <strong>{product.name}</strong><span>{formatPrice(product.price)}</span><small>{stock} units</small>
              </button>;
            })}
          </div>
        </section>
        <aside className="sales-cart">
          <h3><FiShoppingCart /> Current Sale</h3>
          <div className="customer-field"><label htmlFor="pos-phone">Customer WhatsApp / phone</label><input id="pos-phone" inputMode="numeric" maxLength={10} value={phone} onChange={handlePhoneChange} placeholder="Use 07... or 01..." /><small>Enter exactly 10 digits starting with 07 or 01.</small>
            {customerLookupError && <small className="discount-error" role="alert">Saved customer lookup failed ({customerLookupError.code || "unknown-error"}). You can still complete this sale as a walk-in.</small>}
            {matchingCustomers.length > 0 && <div className="customer-suggestions">{matchingCustomers.map((customer) => <button type="button" key={customer.id} onClick={() => selectCustomer(customer)}>{customer.firstName} {customer.secondName || customer.lastName || ""}<small>{customer.whatsappNumber || customer.phone}</small></button>)}</div>}
            {canManageCustomers && !dataLoading && !dataError && customers.length === 0 && <small>No customers yet for {shops.find((shop) => shop.id === selectedShopId)?.name || actor?.shop?.name || "this shop"}. Add the first customer by entering their phone above.</small>}
            {phone && !selectedCustomer && matchingCustomers.length === 0 && <div className="new-customer">{canManageCustomers && <><input value={newCustomerName} onChange={(event) => setNewCustomerName(event.target.value)} placeholder="Optional customer name" /><button type="button" onClick={registerCustomer}>Register customer</button></>}<small>Or continue as a walk-in.</small></div>}
          </div>
          {cart.length === 0 ? <p className="empty-sale">Add products to begin.</p> : pricing.lines.map((line) => {
            const item = cart.find((entry) => entry.key === line.key);
            return <div className={`sale-line ${line.isFree ? "sale-line-free" : ""}`} key={line.key}>
              <div>
                <strong>{line.name}{line.isFree && <em className="sale-free-tag">FREE</em>}</strong>
                {line.isFree
                  ? <span><s>{formatPrice(line.regularTotal)}</s> {formatPrice(0)}{line.freeForKey ? " · added automatically" : ""}</span>
                  : <span>{line.saved > 0 && <s>{formatPrice(line.regularTotal)}</s>} {formatPrice(line.lineTotal)}{line.saved > 0 ? "" : ` (${formatPrice(line.regularPrice)} each)`}</span>}
                {line.offerName && (line.saved > 0 || line.isFree) && <span className="sale-offer-note">{line.offerName} · saves {formatPrice(line.saved)}</span>}
              </div>
              <div className="sale-line-controls">
                {item && !item.freeFor && <button type="button" onClick={() => changeQuantity(item.key, -1)}><FiMinus /></button>}
                <span>{line.quantity}</span>
                {item && !item.freeFor && <button type="button" onClick={() => changeQuantity(item.key, 1)} disabled={unitsOf(item.id) >= stockOf(item.id)}><FiPlus /></button>}
                {item && <button type="button" onClick={() => removeLine(item.key)} aria-label={`Remove ${line.name}`}><FiTrash2 /></button>}
              </div>
            </div>;
          })}
          {pricing.pendingFreeChoices.map((choice) => (
            <FreeItemPicker
              key={choice.offerId}
              label={`${choice.offerName}: pick ${choice.count} free item${choice.count > 1 ? "s" : ""}`}
              products={getEligibleProducts(choice.offer, products, { inStockOnly: true })}
              picks={new Map()}
              max={choice.count}
              limitFor={(product) => getStock(product) - unitsOf(product.id)}
              onChange={(next) => next.forEach((count, id) => {
                const product = productsById.get(id);
                if (product) addFreePick(product, choice.offerId, count);
              })}
            />
          ))}
          {stockIssues.map((entry) => <p key={entry.productId} className="discount-error" role="alert">Not enough stock for {entry.name}: {entry.quantity} needed (free items included), {stockOf(entry.productId)} available.</p>)}
          <div className="payment-options"><strong>Payment method</strong>{paymentMethods.map((method) => <button type="button" key={method.value} className={paymentMethod === method.value ? "active" : ""} onClick={() => setPaymentMethod(method.value)}><span>{method.icon}</span>{method.label}</button>)}</div>
          {offerSavings > 0 && (
            <div className="sale-offer-summary">
              <span>Regular price</span><span>{formatPrice(regularSubtotal)}</span>
              {pricing.offersApplied.map((offer) => <span key={offer.offerId} className="sale-offer-row"><span>{offer.offerName}</span><span>-{formatPrice(offer.saved)}</span></span>)}
              <strong>Offer savings</strong><strong>-{formatPrice(offerSavings)}</strong>
            </div>
          )}
          <label className="discount-field">Discount (KES)
            <input type="number" inputMode="numeric" min="0" max={subtotal} step="1" placeholder="0" value={discountAmount} onChange={(event) => setDiscountAmount(event.target.value)} aria-invalid={Boolean(discountError)} aria-describedby={discountError ? "pos-discount-error" : undefined} />
          </label>
          {discountError && <small id="pos-discount-error" className="discount-error" role="alert">{discountError}</small>}
          <div className="sale-total"><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong><span>Payable</span><strong>{formatPrice(total)}</strong></div>
          <button type="button" className="complete-sale-button" disabled={!cart.length || processing || Boolean(discountError) || stockIssues.length > 0} onClick={openSaleConfirmation}>{processing ? "Completing..." : "Complete Sale"}</button>
        </aside>
      </div>
      {stockConfirmation && (
        <StockConfirmDialog
          summary={stockConfirmation}
          onCancel={() => {
            setStockConfirmation(null);
            saleOperationRef.current = null;
          }}
          onRetry={() => {
            setStockConfirmation(null);
            saleOperationRef.current = null;
            loadData(selectedShopId);
          }}
          onConfirm={completeSale}
        />
      )}
    </div>
  );
}

export default Sales;
