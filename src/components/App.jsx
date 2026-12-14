import { Navigate, Route, Routes } from "react-router-dom";
import { lazy, Suspense, useState, useEffect, useLayoutEffect } from "react";
import emailjs from '@emailjs/browser';
import { CartProvider } from "../context/CartContext";
import { AdminAuthProvider } from "../context/AdminAuthContext.jsx";
import "../styles/App.css";
import Home from "../pages/Home.jsx";
import Product from "../pages/Product.jsx";
import Loader from "../components/Loader.jsx";
import NotFound from "../pages/NotFound.jsx";
import Maintenance from "../pages/Maintenance.jsx";
import AllProducts from "../pages/AllProducts.jsx";
import CategoryPage from "../pages/CategoryPage.jsx";
import OfferPage from "../pages/OfferPage.jsx";
import OffersPage from "../pages/OffersPage.jsx";
import { STOREFRONT_CATEGORIES } from "../utils/storefrontCategories.js";
import ProtectedRoute from "../components/ProtectedRoute.jsx";
import Seo from "../seo/Seo.jsx";
import { NOINDEX } from "../seo/seoData.js";

// Admin/POS, account and checkout pages load on demand, keeping that code out of
// the storefront bundle that shoppers and crawlers download.
const Admin = lazy(() => import("../pages/Admin.jsx"));
const Login = lazy(() => import("../pages/Login.jsx"));
const Register = lazy(() => import("../pages/Register.jsx"));
const Reset = lazy(() => import("../pages/Reset.jsx"));
const Checkout = lazy(() => import("../pages/Checkout.jsx"));
const OrderSuccess = lazy(() => import("../pages/OrderSuccess.jsx"));
const Orders = lazy(() => import("../pages/Orders.jsx"));
const Profile = lazy(() => import("../pages/Profile.jsx"));

// Private and utility routes: never indexed (also sent as an X-Robots-Tag header, see vercel.json).
const noIndex = (title, element) => (
  <>
    <Seo title={title} robots={NOINDEX} />
    {element}
  </>
);

function App() {
  const [isLoading, setIsLoading] = useState(true);

  useLayoutEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);

  useEffect(() => {
    let timeoutId;
    const frameId = window.requestAnimationFrame(() => {
      timeoutId = window.setTimeout(() => setIsLoading(false), 120);
    });

    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    // Initialize EmailJS
    emailjs.init("v5NvpmkGpBwe7W6nZ");
  }, []);

  return (
    <AdminAuthProvider>
      {isLoading ? (
        <Loader />
      ) : (
        <CartProvider>
          <Suspense fallback={null}>
          <Routes>
          <Route path="/" element={<Home />}></Route>
            {/* Maintenance page during build time */}
             {/* <Route path="/" element={<Maintenance />}></Route>*/}
            <Route path="/load-test" element={noIndex("Loris Kenya", <Loader />)}></Route>
            <Route path="/admin" element={noIndex("Loris | Admin", <Admin />)}></Route>
            <Route path="/login" element={noIndex("Login | Loris Kenya", <Login />)}></Route>
            <Route path="/register" element={noIndex("Create an account | Loris Kenya", <Register />)}></Route>
            <Route path="/reset" element={noIndex("Reset password | Loris Kenya", <Reset />)}></Route>
            <Route path="/checkout" element={noIndex("Cart & Checkout | Loris Kenya", <Checkout />)}></Route>
            {/* /product/<name-slug>-<id>. Old /product/<id> and /product/?pid= links redirect inside Product. */}
            <Route path="/product/:id" element={<Product />}></Route>
            <Route path="/product/" element={<Product />}></Route>
            <Route path="/order-success" element={noIndex("Order placed | Loris Kenya", <OrderSuccess />)}></Route>
            <Route path="/orders" element={noIndex("My orders | Loris Kenya", <Orders />)}></Route>
            <Route path="*" element={noIndex("Page not found | Loris Kenya", <NotFound />)}></Route>
            <Route path="/all-products" element={<AllProducts />}></Route>
            <Route path="/offers" element={<OffersPage />}></Route>
            <Route path="/offers/:offerId" element={<OfferPage />}></Route>
            {STOREFRONT_CATEGORIES.map(({ slug }) => (
              <Route key={slug} path={`/${slug}`} element={<CategoryPage key={slug} slug={slug} />} />
            ))}
            {STOREFRONT_CATEGORIES.flatMap(({ slug, legacySlugs = [] }) => legacySlugs.map((legacy) => (
              <Route key={legacy} path={`/${legacy}`} element={<Navigate to={`/${slug}`} replace />} />
            )))}
            <Route
              path="/profile"
              element={noIndex("My account | Loris Kenya",
                <ProtectedRoute>
                  <Profile />
                </ProtectedRoute>
              )}>
            </Route>
          </Routes>
          </Suspense>
        </CartProvider>
      )}
    </AdminAuthProvider>
  );
}

<Routes />;
export default App;
