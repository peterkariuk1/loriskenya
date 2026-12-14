import React, { useState, useEffect } from "react";
import "../styles/admin.css";
import { Link, useNavigate } from "react-router-dom";
import { auth } from "../../firebase/firebaseConfig";
import { signOut } from "firebase/auth";
import {
  FiMenu, FiX, FiHome, FiShoppingBag, FiUsers, FiPackage,
  FiLogOut, FiChevronLeft, FiChevronRight,
  FiList, FiLoader, FiTag, FiSettings, FiLock, FiDatabase
} from "react-icons/fi";
import logoImage from "../assets/lorislogo.png";
import AdminOrders from "../components/AdminOrders";
import UpdateProducts from "../components/UpdateProducts";
import UploadProducts from "../components/UploadProducts";
import Customers from "../components/Customers";
import Sales from "../components/Sales";
import AllSales from "../components/AllSales";
import AdminOffers from "../components/AdminOffers";
import Dashboard from "../components/Dashboard";
import Shops from "../components/Shops.jsx";
import InitializeShopStock from "../components/InitializeShopStock.jsx";
import StockTransfers from "../components/StockTransfers.jsx";
import { useAdminAuth } from "../context/adminAuth.js";
import { canAccessPage, isShopAdmin, isSuperAdmin } from "../utils/adminAccess.js";
import "../styles/requestState.css";

const Admin = () => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [logoutLoading, setLogoutLoading] = useState(false); // Track logout state
  const [showProductUpload, setShowProductUpload] = useState(false);

  const navigate = useNavigate();
  const { firebaseUser, profile, shop, loading: authChecking, error: authError } = useAdminAuth();
  const hasAdminAccess = isSuperAdmin(profile) || isShopAdmin(profile, shop);

  useEffect(() => {
    if (authChecking) return;
    if (!firebaseUser) navigate("/login", { replace: true });
    else if (!hasAdminAccess) navigate("/", { replace: true });
  }, [authChecking, firebaseUser, hasAdminAccess, navigate]);

  // Handle logout functionality
  const handleLogout = async () => {
    try {
      setLogoutLoading(true); // Show loading state

      // Sign out from Firebase Authentication
      await signOut(auth);

      // Redirect to login page or home page
      navigate("/login");

      console.log("User logged out successfully");
    } catch (error) {
      console.error("Logout error:", error);
      alert("Failed to log out. Please try again.");
    } finally {
      setLogoutLoading(false); // Reset loading state
    }
  };

  // Toggle sidebar collapse state
  const toggleSidebar = () => {
    setSidebarCollapsed(!sidebarCollapsed);
  };

  // Toggle mobile menu
  const toggleMobileMenu = () => {
    setMobileOpen(!mobileOpen);
  };

  // Handle navigation tab change
  const handleTabChange = (tab) => {
    setActiveTab(tab);
    if (window.innerWidth < 992) {
      setMobileOpen(false);
    }
  };

  const isLocked = (page) => !canAccessPage(profile, shop, page);

  // Render the appropriate content based on active tab and subtab
  const renderContent = () => {
    if (isLocked(activeTab)) {
      return (
        <section className="admin-locked-page" role="status">
          <FiLock size={24} aria-hidden="true" />
          <p>You don't have access to this page. Please contact your super admin.</p>
        </section>
      );
    }

    switch (activeTab) {
      case "dashboard":
        return <Dashboard onNavigateToTab={handleTabChange} actor={{ firebaseUser, profile, shop }} />;
      case "orders":
        return <AdminOrders actor={{ firebaseUser, profile, shop }} />;
      case "sales":
        return <Sales actor={{ firebaseUser, profile, shop }} />;
      case "all-sales":
        return <AllSales actor={{ firebaseUser, profile, shop }} />;
      case "products":
        return showProductUpload
          ? <><button type="button" className="admin-back-button" onClick={() => setShowProductUpload(false)}>Back to Products</button><UploadProducts actor={{ firebaseUser, profile, shop }} /></>
          : <UpdateProducts
            onAddProduct={() => setShowProductUpload(true)}
            actor={{ firebaseUser, profile, shop }}
          />;
      case "offers":
        return <AdminOffers actor={{ firebaseUser, profile, shop }} />;
      case "customers":
        return <Customers actor={{ firebaseUser, profile, shop }} />;
      case "shops":
        return <Shops actor={{ firebaseUser, profile, shop }} />;
      case "stock-initialization":
        return <InitializeShopStock actor={{ firebaseUser, profile, shop }} />;
      case "transfers":
        return <StockTransfers actor={{ firebaseUser, profile, shop }} />;
      default:
        return <Dashboard onNavigateToTab={handleTabChange} actor={{ firebaseUser, profile, shop }} />;
    }
  };

  // If still checking auth or there was an error
  if (authChecking) {
    return (
      <div className="admin-auth-checking">
        {authError ? (
          <div className="admin-auth-error">
            <p>{authError}</p>
            <button onClick={() => window.location.reload()}>
              Try Again
            </button>
          </div>
        ) : (
          <div className="admin-loading">
            <FiLoader className="spinner" size={32} />
            <p>Verifying permissions...</p>
          </div>
        )}
      </div>
    );
  }

  // Original Admin component render - only shown to admins
  return (
    <>
      {/* Head tags (noindex) are set for this route in App.jsx. */}
      <div className={`admin-container ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        {/* Sidebar */}
        <aside className={`admin-sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
          {/* Sidebar Header */}
          <div className="sidebar-header">
            <div className="logo-container">
              <Link to="/">
                <img src={logoImage} alt="Loris Kenya" className="sidebar-logo" />
              </Link>
              <h1 className="logo">POS</h1>
            </div>

            {/* Mobile close button */}
            <button className="mobile-close-btn" onClick={toggleMobileMenu}>
              <FiX size={24} />
            </button>

            {/* Desktop collapse button */}
            <button className="collapse-btn" onClick={toggleSidebar}>
              {sidebarCollapsed ? <FiChevronRight size={20} /> : <FiChevronLeft size={20} />}
            </button>
          </div>

          {/* Navigation */}
          <div className="sidebar-nav">
            <ul>
              <li className={`${activeTab === "dashboard" ? "active" : ""} ${isLocked("dashboard") ? "locked" : ""}`}>
                <button onClick={() => handleTabChange("dashboard")} aria-label={`Dashboard${isLocked("dashboard") ? " (locked)" : ""}`}>
                  <FiHome size={18} />
                  <span>Dashboard</span>
                  {isLocked("dashboard") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>
              {isSuperAdmin(profile) && (
                <>
                  <li className={activeTab === "shops" ? "active" : ""}>
                    <button onClick={() => handleTabChange("shops")}>
                      <FiSettings size={18} />
                      <span>Shops</span>
                    </button>
                  </li>
                  <li className={activeTab === "stock-initialization" ? "active" : ""}>
                    <button onClick={() => handleTabChange("stock-initialization")}>
                      <FiDatabase size={18} />
                      <span>Initialize Stock</span>
                    </button>
                  </li>
                </>
              )}
              <li className={`${activeTab === "orders" ? "active" : ""} ${isLocked("orders") ? "locked" : ""}`}>
                <button onClick={() => handleTabChange("orders")} aria-label={`Orders${isLocked("orders") ? " (locked)" : ""}`}>
                  <FiShoppingBag size={18} />
                  <span>Orders</span>
                  {isLocked("orders") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>
              <li className={`${activeTab === "sales" ? "active" : ""} ${isLocked("sales") ? "locked" : ""}`}>
                <button onClick={() => handleTabChange("sales")} aria-label={`Sales / POS${isLocked("sales") ? " (locked)" : ""}`}>
                  <FiShoppingBag size={18} />
                  <span>Sales / POS</span>
                  {isLocked("sales") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>

              <li className={`${activeTab === "all-sales" ? "active" : ""} ${isLocked("all-sales") ? "locked" : ""}`}>
                <button onClick={() => handleTabChange("all-sales")} aria-label={`All Sales${isLocked("all-sales") ? " (locked)" : ""}`}>
                  <FiList size={18} />
                  <span>All Sales</span>
                  {isLocked("all-sales") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>

              <li className={`${activeTab === "products" ? "active" : ""} ${isLocked("products") ? "locked" : ""}`}>
                <button
                  onClick={() => handleTabChange("products")}
                  aria-label={`Products${isLocked("products") ? " (locked)" : ""}`}
                >
                  <FiPackage size={18} />
                  <span>Products</span>
                  {isLocked("products") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>

              <li className={`${activeTab === "transfers" ? "active" : ""} ${isLocked("transfers") ? "locked" : ""}`}>
                <button onClick={() => handleTabChange("transfers")} aria-label={`Shop transfers${isLocked("transfers") ? " (locked)" : ""}`}>
                  <FiDatabase size={18} />
                  <span>Shop Transfers</span>
                  {isLocked("transfers") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>

              <li className={`${activeTab === "offers" ? "active" : ""} ${isLocked("offers") ? "locked" : ""}`}>
                <button onClick={() => handleTabChange("offers")} aria-label={`Offers${isLocked("offers") ? " (locked)" : ""}`}>
                  <FiTag size={18} />
                  <span>Offers</span>
                  {isLocked("offers") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>

              <li className={`${activeTab === "customers" ? "active" : ""} ${isLocked("customers") ? "locked" : ""}`}>
                <button onClick={() => handleTabChange("customers")} aria-label={`Customers${isLocked("customers") ? " (locked)" : ""}`}>
                  <FiUsers size={18} />
                  <span>Customers</span>
                  {isLocked("customers") && <FiLock className="admin-tab-lock" size={14} aria-hidden="true" />}
                </button>
              </li>
            </ul>
          </div>

          {/* Sidebar Footer */}
          <div className="sidebar-footer">
            <button 
              className={`logout-btn ${logoutLoading ? 'loading' : ''}`} 
              onClick={handleLogout}
              disabled={logoutLoading}
            >
              {logoutLoading ? (
                <span className="logout-loading">Logging out...</span>
              ) : (
                <>
                  <FiLogOut size={18} />
                  <span>Logout</span>
                </>
              )}
            </button>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="admin-content">
          {/* Mobile menu button only */}
          <div className="mobile-menu-container">
            <button className="mobile-menu-btn" onClick={toggleMobileMenu}>
              <FiMenu size={24} />
            </button>
          </div>

          {/* Page content */}
          <div className="admin-page-content">
            {renderContent()}
          </div>
        </main>
      </div>
    </>
  );
};

export default Admin;
