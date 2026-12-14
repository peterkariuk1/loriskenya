import React, { useState, useEffect } from "react";
import "../styles/admin.css";
import { Link, useNavigate } from "react-router-dom";
import { auth } from "../../firebase/firebaseConfig";
import { signOut } from "firebase/auth";
import {
  FiMenu, FiX, FiHome, FiShoppingBag, FiUsers, FiPackage,
  FiLogOut, FiChevronLeft, FiChevronRight,
  FiList, FiLoader, FiTag, FiSettings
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
import { useAdminAuth } from "../context/adminAuth.js";
import { isShopAdmin, isSuperAdmin } from "../utils/adminAccess.js";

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

  // Render the appropriate content based on active tab and subtab
  const renderContent = () => {
    switch (activeTab) {
      case "dashboard":
        return <Dashboard onNavigateToTab={handleTabChange} />;
      case "orders":
        return <AdminOrders isAdmin={true} />;
      case "sales":
        return <Sales />;
      case "all-sales":
        return <AllSales />;
      case "products":
        return showProductUpload
          ? <><button type="button" className="admin-back-button" onClick={() => setShowProductUpload(false)}>Back to Products</button><UploadProducts /></>
          : <UpdateProducts onAddProduct={() => setShowProductUpload(true)} />;
      case "offers":
        return <AdminOffers />;
      case "customers":
        return <Customers />;
      case "shops":
        return <Shops />;
      default:
        return <Dashboard onNavigateToTab={handleTabChange} />;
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
              <li className={activeTab === "dashboard" ? "active" : ""}>
                <button onClick={() => handleTabChange("dashboard")}>
                  <FiHome size={18} />
                  <span>Dashboard</span>
                </button>
              </li>
              {isSuperAdmin(profile) && (
                <li className={activeTab === "shops" ? "active" : ""}>
                  <button onClick={() => handleTabChange("shops")}>
                    <FiSettings size={18} />
                    <span>Shops</span>
                  </button>
                </li>
              )}
              <li className={activeTab === "orders" ? "active" : ""}>
                <button onClick={() => handleTabChange("orders")}>
                  <FiShoppingBag size={18} />
                  <span>Orders</span>
                </button>
              </li>
              <li className={activeTab === "sales" ? "active" : ""}>
                <button onClick={() => handleTabChange("sales")}>
                  <FiShoppingBag size={18} />
                  <span>Sales / POS</span>
                </button>
              </li>
              <li className={activeTab === "all-sales" ? "active" : ""}>
                <button onClick={() => handleTabChange("all-sales")}>
                  <FiList size={18} />
                  <span>All Sales</span>
                </button>
              </li>

              <li className={activeTab === "products" ? "active" : ""}>
                <button
                  onClick={() => handleTabChange("products")}
                >
                  <FiPackage size={18} />
                  <span>Products</span>
                </button>
              </li>

              <li className={activeTab === "offers" ? "active" : ""}>
                <button onClick={() => handleTabChange("offers")}>
                  <FiTag size={18} />
                  <span>Offers</span>
                </button>
              </li>

              <li className={activeTab === "customers" ? "active" : ""}>
                <button onClick={() => handleTabChange("customers")}>
                  <FiUsers size={18} />
                  <span>Customers</span>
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
