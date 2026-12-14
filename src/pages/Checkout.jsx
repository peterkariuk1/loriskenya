import { useState, useEffect, useMemo } from "react";
import "../styles/checkout.css";
import logoImage from "../assets/lorislogo.png";
import { Link, useNavigate } from "react-router-dom";
import { getCartKey, useCart } from "../context/CartContext";
import { db, auth } from "../../firebase/firebaseConfig";
import { setDoc, doc, getDoc } from "firebase/firestore";
import { getStockQuantity, isProductAvailable } from "../utils/inventory";
import { normalizeKenyanPhone } from "../utils/phone";
import { buildWhatsAppOrderMessage, getWhatsAppOrderUrl } from "../utils/whatsappOrder.js";
import emailjs from "@emailjs/browser";
import { useOffersLoaded, useStorefrontOffers } from "../data/offerStore.js";
import { getCachedProducts, getProducts } from "../data/productStore.js";
import { getEligibleProducts } from "../offers/offerModel.js";
import FreeItemPicker from "../components/FreeItemPicker.jsx";
import "../styles/offerCards.css";
import { computeCartTotals } from "../offers/pricing.js";
import OfferPrice from "../components/OfferPrice.jsx";

const Checkout = () => {
  const navigate = useNavigate();
  const [orderMethod, setOrderMethod] = useState("whatsapp");
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    phone: "",
    deliveryNotes: "",
  });
  const [isProcessing, setIsProcessing] = useState(false);
  const {
    cart: cartItems,
    updateQuantity,
    removeFromCart: removeItem,
    clearCart,
    addFreeItem,
  } = useCart();

  const EMAILJS_SERVICE_ID = "service_dcl2ixr";
  const EMAILJS_TEMPLATE_ID = "template_n8yvs08";
  const EMAILJS_USER_ID = "v5NvpmkGpBwe7W6nZ";

  // Prices, offers and savings come from the shared pricing module.
  const offers = useStorefrontOffers();
  const pricing = useMemo(
    () => computeCartTotals(cartItems.map((item) => ({
      key: getCartKey(item),
      product: item,
      quantity: item.quantity,
      freeFor: item.freeFor,
    })), offers),
    [cartItems, offers]
  );
  const total = pricing.total;
  const offersLoaded = useOffersLoaded();

  // Free picks that no longer apply (bought item removed, offer ended) leave the cart.
  useEffect(() => {
    if (!offersLoaded) return;
    pricing.rejectedFreeChoices.forEach((reject) => {
      const item = cartItems.find((cartItem) => getCartKey(cartItem) === reject.key);
      if (!item) return;
      if (reject.reason === "not_entitled") updateQuantity(reject.key, item.quantity - reject.quantity);
      else removeItem(reject.key);
    });
  }, [offersLoaded, pricing, cartItems, updateQuantity, removeItem]);

  // Products to choose earned free items from (shared product cache).
  const [catalog, setCatalog] = useState(getCachedProducts);
  const needsCatalog = pricing.pendingFreeChoices.length > 0 && catalog.length === 0;
  useEffect(() => {
    if (!needsCatalog) return undefined;
    let active = true;
    getProducts()
      .then((products) => { if (active) setCatalog(products); })
      .catch((error) => console.error("Error loading free item choices:", error));
    return () => { active = false; };
  }, [needsCatalog]);

  const unitsInCart = (productId) => pricing.lines
    .filter((line) => line.productId === productId)
    .reduce((sum, line) => sum + line.quantity, 0);

  // Every unit handed over (paid and free) must be in stock. Returns the first short item's name.
  const findStockProblem = async () => {
    const units = new Map();
    pricing.lines.forEach((line) => {
      const entry = units.get(line.productId) || { name: line.name, quantity: 0 };
      entry.quantity += line.quantity;
      units.set(line.productId, entry);
    });
    const entries = [...units];
    const snapshots = await Promise.all(entries.map(([id]) => getDoc(doc(db, "products", id))));
    const index = snapshots.findIndex((snapshot, i) => (
      !snapshot.exists() || !isProductAvailable(snapshot.data()) || getStockQuantity(snapshot.data()) < entries[i][1].quantity
    ));
    return index >= 0 ? entries[index][1].name : null;
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const getOrderId = () => {
    return `LOR-${Date.now().toString().substring(7)}`;
  };

  const sendOrderConfirmationEmail = async (orderData) => {
    try {
      const formattedItems = orderData.items.map((item) => ({
        name: item.name,
        image_url: item.image || "https://placehold.co/64x64?text=No+Image",
        units: item.quantity,
        price: item.price.toLocaleString(),
      }));

      // Simplified costs without tax and shipping
      const formattedCosts = {
        total: orderData.total.toLocaleString(),
      };

      const templateParams = {
        order_id: orderData.id,
        orders: formattedItems,
        cost: formattedCosts,
        email: orderData.shippingAddress.email,
        to_name: orderData.shippingAddress.fullName,
        reply_to: "loriskenyaltd@gmail.com",
        logo_url:
          "https://f003.backblazeb2.com/file/loris-product-images/lorislogo.png",
      };

      const response = await emailjs.send(
        EMAILJS_SERVICE_ID,
        EMAILJS_TEMPLATE_ID,
        templateParams,
        EMAILJS_USER_ID
      );

      console.log("Email sent successfully:", response);
      return true;
    } catch (error) {
      console.error("Failed to send email:", error);
      return false;
    }
  };

  const handleNormalOrder = async (orderId) => {
    try {
      setIsProcessing(true);
      const shortItem = await findStockProblem();
      if (shortItem) {
        alert(`Sorry, we don't have enough ${shortItem} for this order (free items included).`);
        setIsProcessing(false);
        return;
      }

      const user = auth.currentUser;
      const normalizedPhone = normalizeKenyanPhone(formData.phone, { allowInternational: false });
      if (!normalizedPhone) throw new Error("Enter a Kenyan phone number starting with 07 or 01.");

      const orderData = {
        id: orderId,
        userId: user ? user.uid : "guest",
        userEmail: user ? user.email : formData.email,
        items: pricing.lines.map((line) => ({
          id: line.productId,
          name: line.name,
          price: line.appliedPrice,
          quantity: line.quantity,
          category: line.product.category || "Uncategorized",
          image: line.product.image || "",
          regularPrice: line.regularPrice,
          lineTotal: line.lineTotal,
          offerId: line.offerId,
          offerName: line.offerName,
          offerType: line.offerType,
          isFree: line.isFree,
        })),
        total,
        totalSaved: pricing.totalSaved,
        status: "pending",
        orderMethod: "website",
        shippingAddress: {
          fullName: formData.fullName,
          phone: normalizedPhone,
          email: formData.email,
          notes: formData.deliveryNotes,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      if (user) {
        await setDoc(doc(db, "users", user.uid, "orders", orderId), orderData);
      }

      await setDoc(doc(db, "orders", orderId), {
        ...orderData,
        userDisplayName: user ? user.displayName || "" : formData.fullName,
      });

      if (!user) {
        try {
          sessionStorage.setItem(`guest-order:${orderId}`, JSON.stringify({
            createdAt: orderData.createdAt.toISOString(),
            total: orderData.total,
            itemCount: orderData.items.length,
            status: orderData.status,
            orderMethod: orderData.orderMethod,
          }));
        } catch (storageError) {
          console.warn("Guest order summary could not be saved for this browser session.", storageError);
        }
      }

      await sendOrderConfirmationEmail(orderData);

      clearCart();

      navigate(`/order-success?orderId=${orderId}`);
    } catch (error) {
      console.error("Error saving order:", error);
      alert(
        "We encountered an error processing your order. Please try again or contact customer support."
      );
      setIsProcessing(false);
    }
  };

  const handleWhatsAppOrder = async (orderId) => {
    const shortItem = await findStockProblem();
    if (shortItem) {
      alert(`Sorry, we don't have enough ${shortItem} for this order (free items included).`);
      return;
    }
    const message = buildWhatsAppOrderMessage(orderId, pricing.lines, total);
    const whatsappURL = getWhatsAppOrderUrl(message);

    const OpenWhatsApp = async () => {
      clearCart();
      window.open(whatsappURL, "_blank");
    };

    OpenWhatsApp();
  };

  const handleCheckout = () => {
    const orderId = getOrderId();

    if (orderMethod === "whatsapp") {
      handleWhatsAppOrder(orderId);
    } else {
      if (!formData.fullName || !formData.email || !formData.phone) {
        alert("Please fill in all required fields");
        return;
      }
      handleNormalOrder(orderId);
    }
  };

  useEffect(() => {
    const fetchUserData = async () => {
      const user = auth.currentUser;
      if (user) {
        try {
          const userDoc = await getDoc(doc(db, "users", user.uid));
          if (userDoc.exists()) {
            const userData = userDoc.data();

            setFormData((prev) => ({
              ...prev,
              fullName:
                userData.firstName && userData.lastName
                  ? `${userData.firstName} ${userData.lastName}`
                  : prev.fullName,
              email: user.email || prev.email,
              phone: userData.phone || prev.phone,
            }));
          }
        } catch (error) {
          console.error("Error fetching user data:", error);
        }
      }
    };

    fetchUserData();
  }, []);

  return (
    <div className="checkout-page">
      <div className="checkout-header">
        <img src={logoImage} alt="Loris Perfume" />
        <h1>Checkout</h1>
      </div>

      <div className="checkout-container">
        <div className="cart-section">
          <h2>Your Cart ({cartItems.length} items)</h2>

          {cartItems.length === 0 ? (
            <div className="empty-cart">
              <p>Your cart is empty</p>
              <Link to="/">Continue Shopping</Link>
            </div>
          ) : (
            <div className="cart-items">
              {pricing.pendingFreeChoices.map((choice) => (
                <FreeItemPicker
                  key={choice.offerId}
                  label={`You've earned ${choice.count} free scent${choice.count > 1 ? "s" : ""} with ${choice.offerName}. Pick ${choice.count > 1 ? "them" : "it"}:`}
                  products={getEligibleProducts(choice.offer, catalog, { inStockOnly: true })}
                  picks={new Map()}
                  max={choice.count}
                  limitFor={(product) => getStockQuantity(product) - unitsInCart(product.id)}
                  onChange={(next) => next.forEach((count, id) => {
                    const product = catalog.find((item) => item.id === id);
                    if (product) addFreeItem(product, choice.offerId, count);
                  })}
                />
              ))}
              {pricing.lines.map((line) => {
                const item = cartItems.find((cartItem) => getCartKey(cartItem) === line.key);
                const includedFree = Boolean(line.freeForKey);
                return (
                <div className={`cart-item ${line.isFree ? "cart-item-free" : ""}`} key={line.key}>
                  <div className="cart-item-image">
                    <img
                      src={
                        line.product.image ||
                        "https://placehold.co/300x300?text=No+Image"
                      }
                      alt={line.name}
                      loading="lazy"
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.src =
                          "https://placehold.co/300x300?text=No+Image";
                      }}
                    />
                  </div>
                  <div className="cart-item-details">
                    <h3>
                      {line.name}
                      {line.isFree && <span className="cart-free-badge">Free</span>}
                    </h3>
                    <p className="item-category">
                      {line.product.category || "Uncategorized"}
                    </p>
                    <p className="item-price">
                      <OfferPrice
                        display={{ price: line.appliedPrice, regularPrice: line.regularPrice }}
                        formatPrice={(value) => `KSh ${value.toLocaleString()}`}
                      />
                    </p>
                    {line.offerName && (line.saved > 0 || line.isFree) && (
                      <p className="item-offer">
                        {includedFree ? `Included free with your ${line.name} · ${line.offerName}` : line.offerName}
                      </p>
                    )}
                    {!line.isFree && item && (
                      <div className="quantity-controls">
                        <button
                          onClick={() =>
                            updateQuantity(line.key, item.quantity - 1)
                          }
                          disabled={item.quantity <= 1}
                        >
                          -
                        </button>
                        <span>{item.quantity}</span>
                        <button
                          onClick={() =>
                            updateQuantity(line.key, item.quantity + 1)
                          }
                        >
                          +
                        </button>
                      </div>
                    )}
                    {line.isFree && <p className="item-offer">Qty {line.quantity}</p>}
                  </div>
                  <div className="cart-item-subtotal">
                    <p>
                      {line.isFree ? "KSh 0" : `KSh ${line.lineTotal.toLocaleString()}`}
                    </p>
                    {line.saved > 0 && (
                      <small className="item-saving">You save KSh {line.saved.toLocaleString()}</small>
                    )}
                    {!includedFree && (
                      <button
                        className="remove-item"
                        onClick={() => removeItem(line.key)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="checkout-section">
          <div className="order-summary">
            <h2>Order Summary</h2>
            {pricing.totalSaved > 0 && (
              <>
                <div className="summary-row">
                  <span>Subtotal</span>
                  <span>KSh {pricing.regularTotal.toLocaleString()}</span>
                </div>
                <div className="summary-row summary-saving">
                  <span>Offer savings</span>
                  <span>-KSh {pricing.totalSaved.toLocaleString()}</span>
                </div>
              </>
            )}
            <div className="summary-row total">
              <span>Total</span>
              <span>KSh {total.toLocaleString()}</span>
            </div>
            <p className="included-info">Prices are inclusive of taxes</p>
          </div>

          <div className="order-method">
            <h2>How would you like to place your order?</h2>
            <div className="order-options">
              <div
                className={`order-option ${
                  orderMethod === "whatsapp" ? "selected" : ""
                }`}
                onClick={() => setOrderMethod("whatsapp")}
              >
                <div className="option-radio">
                  {orderMethod === "whatsapp" && (
                    <div className="radio-inner"></div>
                  )}
                </div>
                <div className="option-label">
                  <span>WhatsApp Order</span>
                  <small>
                    Place your order via WhatsApp for direct communication
                  </small>
                </div>
              </div>
            </div>

            {orderMethod === "whatsapp" && (
              <div className="whatsapp-info">
                <p className="order-instructions">
                  When you click "Place Order", we'll open WhatsApp with your
                  order details pre-filled. You can add any additional comments
                  before sending.
                </p>
              </div>
            )}
          </div>

          <div
            className={`order-option ${
              orderMethod === "normal" ? "selected" : ""
            }`}
            onClick={() => setOrderMethod("normal")}
          >
            <div className="option-radio">
              {orderMethod === "normal" && <div className="radio-inner"></div>}
            </div>
            <div className="option-label">
              <span>Standard Order</span>
              <small>Place your order through our website directly</small>
            </div>
          </div>

          {orderMethod === "normal" && (
            <div className="shipping-info">
              <h2>Contact Information</h2>
              <div className="form-row">
                <input
                  type="text"
                  name="fullName"
                  placeholder="Full Name"
                  value={formData.fullName}
                  onChange={handleInputChange}
                />
              </div>
              <div className="form-row">
                <input
                  type="email"
                  name="email"
                  placeholder="Email Address"
                  value={formData.email}
                  onChange={handleInputChange}
                />
              </div>
              <div className="form-row">
                <input
                  type="tel"
                  name="phone"
                  placeholder="Phone Number"
                  value={formData.phone}
                  onChange={handleInputChange}
                />
              </div>
              <div className="form-row">
                <textarea
                  name="deliveryNotes"
                  placeholder="Any Special Instructions (Optional)"
                  value={formData.deliveryNotes}
                  onChange={handleInputChange}
                ></textarea>
              </div>
            </div>
          )}

          <button
            className={`checkout-button ${orderMethod === "whatsapp" ? "checkout-button-whatsapp" : ""}`}
            onClick={handleCheckout}
            disabled={isProcessing}
          >
            {isProcessing
              ? "Processing..."
              : orderMethod === "whatsapp"
              ? "Order via WhatsApp"
              : "Place Order"}
          </button>

          <p className="back-to-shopping">
            <Link to="/products">Continue Shopping</Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default Checkout;
