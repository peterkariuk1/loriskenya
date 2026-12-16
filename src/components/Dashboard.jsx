import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FiDollarSign, FiShoppingCart, FiUsers, FiPackage,
  FiArrowRight, FiEye, FiAlertCircle, FiCalendar, FiLoader, FiRefreshCw
} from 'react-icons/fi';
import { db } from '../../firebase/firebaseConfig';
import { collection, getDocs, limit, onSnapshot, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { buildInventoryViewProducts } from '../utils/shopInventory.js';
import { aggregateTodayPosSales, nairobiDayBounds } from '../utils/todayPosSales.js';
import { getShopDisplayName } from '../utils/shopLabels.js';
import RequestState from './RequestState.js';
import '../styles/dashboard.css';

const Dashboard = ({ onNavigateToTab, actor }) => {
  const superAdmin = actor?.profile?.role === 'super_admin';
  const inventoryActor = useMemo(() => ({
    profile: actor?.profile,
    shop: actor?.shop,
  }), [actor?.profile, actor?.shop]);
  // State for storing Firebase data
  const [stats, setStats] = useState({
    revenue: 0,
    orders: 0,
    customers: 0,
    products: 0
  });
  const [recentOrders, setRecentOrders] = useState([]);
  const [topProducts, setTopProducts] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [todaySales, setTodaySales] = useState(null);
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesError, setSalesError] = useState(null);
  const [salesUpdatedAt, setSalesUpdatedAt] = useState(null);
  const [stockMovements, setStockMovements] = useState([]);
  const [movementsLoading, setMovementsLoading] = useState(true);
  const [movementsError, setMovementsError] = useState(null);
  const [recentOrdersLoading, setRecentOrdersLoading] = useState(true);
  const [recentOrdersError, setRecentOrdersError] = useState(null);
  const [activityRetry, setActivityRetry] = useState(0);

  const refreshTodaySales = useCallback(async () => {
    setSalesLoading(true);
    setSalesError(null);
    try {
      const { start, end } = nairobiDayBounds();
      const shopId = actor?.shop?.id;
      if (!superAdmin && !shopId) throw new Error('Your assigned shop could not be verified.');
      const snapshot = await getDocs(query(
        collection(db, 'orders'),
        ...(!superAdmin ? [where('shopId', '==', shopId), where('orderMethod', '==', 'pos')] : []),
        where('createdAt', '>=', Timestamp.fromDate(start)),
        where('createdAt', '<', Timestamp.fromDate(end))
      ));
      const sales = aggregateTodayPosSales(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      setTodaySales(sales);
      setSalesUpdatedAt(new Date());
    } catch (err) {
      console.error('Error fetching POS sales today:', err);
      setSalesError(err);
    } finally {
      setSalesLoading(false);
    }
  }, [actor?.shop?.id, superAdmin]);

  // Get formatted date for the header
  const getCurrentDate = () => {
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    return new Date().toLocaleDateString('en-US', options);
  };

  useEffect(() => {
    refreshTodaySales();
    let active = true;
    let unsubscribeRecentOrders = () => {};
    const shopId = actor?.shop?.id;
    if (!superAdmin && !shopId) {
      setRecentOrders([]);
      setRecentOrdersLoading(false);
      setRecentOrdersError(new Error('Your assigned shop could not be verified.'));
      setMovementsError(new Error('Your assigned shop could not be verified.'));
      setMovementsLoading(false);
      return () => { active = false; };
    }
    setRecentOrdersLoading(true);
    setMovementsLoading(true);
    setMovementsError(null);
    const loadRecentActivity = async () => {
      try {
        const [shopsSnapshot, movementsResult] = await Promise.all([
          superAdmin ? getDocs(collection(db, 'shops')) : Promise.resolve(null),
          getDocs(query(
            collection(db, 'stock_movements'),
            ...(!superAdmin ? [where('shopId', '==', shopId)] : []),
            orderBy('createdAt', 'desc'),
            limit(10)
          )).then((snapshot) => ({ snapshot }), (error) => ({ error })),
        ]);
        if (!active) return;
        const existingShopIds = new Set((shopsSnapshot?.docs || []).map((shopDoc) => shopDoc.id));
        if (movementsResult.error) {
          console.error('Error fetching recent stock movements:', movementsResult.error);
          setStockMovements([]);
          setMovementsError(movementsResult.error);
        } else {
          setStockMovements(movementsResult.snapshot.docs.map((item) => {
            const movement = { id: item.id, ...item.data() };
            return {
              ...movement,
              shopDisplayName: superAdmin
                ? getShopDisplayName(movement.shopId, movement.shopName, existingShopIds)
                : movement.shopName || actor?.shop?.name || '',
            };
          }));
          setMovementsError(null);
        }
        const recentOrdersQuery = query(
          collection(db, 'orders'),
          ...(!superAdmin ? [where('shopId', '==', shopId), where('orderMethod', '==', 'pos')] : []),
          orderBy('createdAt', 'desc'),
          limit(5)
        );
        unsubscribeRecentOrders = onSnapshot(recentOrdersQuery, (snapshot) => {
          setRecentOrdersError(null);
          setRecentOrdersLoading(false);
          setRecentOrders(snapshot.docs.map((orderDoc) => {
            const order = { id: orderDoc.id, ...orderDoc.data() };
            const status = order.status || 'confirmed';
            return {
              id: order.orderNumber || order.id,
              customer: order.shippingAddress?.fullName || order.customerName || 'Anonymous',
              shopDisplayName: superAdmin
                ? getShopDisplayName(
                  order.handledByShopId || order.shopId,
                  order.handledByShopName || order.shopName,
                  existingShopIds,
                )
                : order.handledByShopName || actor?.shop?.name || order.shopName || '',
              date: order.createdAt?.toDate ? order.createdAt.toDate().toISOString().split('T')[0] : (order.createdAt ? new Date(order.createdAt).toISOString().split('T')[0] : 'Unknown'),
              total: `KSh ${(parseFloat(order.total) || 0).toLocaleString()}`,
              status: status.charAt(0).toUpperCase() + status.slice(1)
            };
          }));
        }, (err) => {
          console.error('Error listening for recent orders:', err);
          setRecentOrdersError(err);
          setRecentOrdersLoading(false);
        });
      } catch (err) {
        if (!active) return;
        console.error('Error fetching stock movements:', err);
        setMovementsError(err);
        setRecentOrdersError(err);
        setRecentOrdersLoading(false);
      } finally {
        if (active) setMovementsLoading(false);
      }
    };
    loadRecentActivity();
    return () => {
      active = false;
      unsubscribeRecentOrders();
    };
  }, [activityRetry, actor?.shop?.id, actor?.shop?.name, refreshTodaySales, superAdmin]);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const shopId = actor?.shop?.id;
      if (!superAdmin && !shopId) throw new Error('Your assigned shop could not be verified.');

      const orderRequests = superAdmin
        ? [getDocs(collection(db, 'orders'))]
        : [
          getDocs(query(
            collection(db, 'orders'),
            where('shopId', '==', shopId),
            where('orderMethod', '==', 'pos')
          )),
          ...(actor?.shop?.permissions?.orders === true
            ? [getDocs(query(collection(db, 'orders'), where('handledByShopId', '==', shopId)))]
            : []),
        ];
      const [orderSnapshots, customerProfileSnapshot, customersSnapshot, productsSnapshot, stockSnapshot] = await Promise.all([
        Promise.all(orderRequests),
        superAdmin
          ? getDocs(query(collection(db, 'users'), where('role', '==', 'customer')))
          : Promise.resolve(null),
        superAdmin
          ? getDocs(collection(db, 'pos_customers'))
          : getDocs(query(collection(db, 'pos_customers'), where('shopId', '==', shopId))),
        getDocs(query(collection(db, 'products'))),
        superAdmin
          ? Promise.resolve(null)
          : getDocs(query(collection(db, 'shop_stock'), where('shopId', '==', shopId))),
      ]);
      const ordersData = [...new Map(orderSnapshots.flatMap((snapshot) => (
        snapshot.docs.map((orderDoc) => [orderDoc.id, { id: orderDoc.id, ...orderDoc.data() }])
      ))).values()].sort((first, second) => {
        const firstDate = first.createdAt?.toDate ? first.createdAt.toDate().getTime() : new Date(first.createdAt || 0).getTime();
        const secondDate = second.createdAt?.toDate ? second.createdAt.toDate().getTime() : new Date(second.createdAt || 0).getTime();
        return secondDate - firstDate;
      });
      const totalRevenue = ordersData.reduce((sum, order) => sum + (parseFloat(order.total) || 0), 0);
      const customersData = customersSnapshot.docs.map((customerDoc) => ({
        id: customerDoc.id,
        ...customerDoc.data(),
      }));
      const customerProfiles = customerProfileSnapshot?.docs.map((customerDoc) => ({
        id: customerDoc.id,
        ...customerDoc.data(),
      })) || [];

      const productsData = productsSnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
      const productsCount = productsSnapshot.size;
      const inventoryProducts = buildInventoryViewProducts(
        productsData,
        stockSnapshot?.docs.map((stockDoc) => ({ id: stockDoc.id, ...stockDoc.data() })) || [],
        { actor: inventoryActor, selectedShopId: 'all' }
      );

      const lowStockProducts = inventoryProducts.filter((product) => product.stockQuantity < 5);

      const productSalesMap = {};

      ordersData.forEach(order => {
        if (order.items && Array.isArray(order.items)) {
          order.items.forEach(item => {
            const productId = item.productId || item.id;
            const quantity = item.quantity || 1;
            const price = item.price || 0;

            if (!productSalesMap[productId]) {
              productSalesMap[productId] = {
                name: item.name || 'Unknown Product',
                sales: 0,
                revenue: 0
              };
            }

            productSalesMap[productId].sales += quantity;
            productSalesMap[productId].revenue += (quantity * price);
          });
        }
      });

      const topProductsData = Object.keys(productSalesMap)
        .map(id => ({
          id,
          name: productSalesMap[id].name,
          sales: productSalesMap[id].sales,
          revenue: `KSh ${productSalesMap[id].revenue.toLocaleString()}`
        }))
        .sort((a, b) => b.sales - a.sales)
        .slice(0, 4);

      const alertsData = [];

      if (lowStockProducts.length > 0) {
        alertsData.push({
          id: 1,
          message: `${lowStockProducts.length} products are low in stock`,
          type: 'warning'
        });
      }

      const oneWeekAgo = new Date();
      oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
      const newCustomersCount = [...customersData, ...customerProfiles].filter((customer) => {
        const createdAt = customer.createdAt?.toDate ? customer.createdAt.toDate() : new Date(customer.createdAt || 0);
        return createdAt >= oneWeekAgo;
      }).length;

      if (newCustomersCount > 0) {
        alertsData.push({
          id: 2,
          message: `${newCustomersCount} new customer registrations this week`,
          type: 'info'
        });
      }

      setStats({
        revenue: totalRevenue,
        orders: ordersData.length,
        customers: customersData.length + customerProfiles.length,
        products: productsCount
      });

      setTopProducts(topProductsData);
      setAlerts(alertsData);
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [actor?.shop?.id, actor?.shop?.permissions?.orders, inventoryActor, superAdmin]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // Transform data for display
  const statsForDisplay = [
    {
      id: 1,
      title: "Total Revenue",
      value: `KSh ${stats.revenue.toLocaleString()}`,
      icon: <FiDollarSign />
    },
    {
      id: 2,
      title: "Orders",
      value: stats.orders.toString(),
      icon: <FiShoppingCart />
    },
    {
      id: 3,
      title: superAdmin ? "Customers" : "POS Customers",
      value: stats.customers.toString(),
      icon: <FiUsers />
    },
    {
      id: 4,
      title: "Products",
      value: stats.products.toString(),
      icon: <FiPackage />
    }
  ];

  if (loading || error) return (
    <div className="dashboard">
      <RequestState loading={loading} error={error} resource="dashboard data" loadingMessage="Loading dashboard data..." onRetry={fetchDashboardData} />
    </div>
  );

  return (
    <div className="dashboard">
      {/* Dashboard Header */}
      <div className="dashboard-header">
        <div className="dashboard-title">
          <h2>Dashboard Overview</h2>
          <p className="subtitle">Welcome back to Loris Admin</p>
        </div>
        <div className="dashboard-date">
          <FiCalendar size={16} />
          <span>{getCurrentDate()}</span>
        </div>
      </div>

      {/* Stats Section */}
      <div className="stats-container">
        {statsForDisplay.map(stat => (
          <div className="stat-card" key={stat.id}>
            <div className="stat-icon">{stat.icon}</div>
            <div className="stat-details">
              <h3>{stat.title}</h3>
              <p className="stat-value">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="dashboard-grid dashboard-extra-grid">
        <section className="dashboard-card today-sales-card">
          <div className="card-header">
            <h3>POS Sales Today</h3>
            <button className="view-all-btn" onClick={refreshTodaySales} disabled={salesLoading} aria-label="Refresh POS sales">
              <FiRefreshCw className={salesLoading ? 'spinner' : ''} /> Refresh
            </button>
          </div>
          {salesError ? <RequestState error={salesError} resource="today's POS sales" onRetry={refreshTodaySales} /> : salesLoading && !todaySales ? <RequestState loading loadingMessage="Loading today's POS sales..." /> : todaySales && <>
            <div className="today-sales-stats">
              <div><span>Revenue received</span><strong>KSh {todaySales.revenue.toLocaleString()}</strong></div>
              <div><span>Transactions</span><strong>{todaySales.transactions}</strong></div>
              <div><span>Average sale</span><strong>KSh {todaySales.averageSale.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
            </div>
            {todaySales.transactions === 0 && <p className="empty-state">No qualifying POS sales today.</p>}
            <div className="payment-breakdown"><strong>By payment method</strong>{Object.entries(todaySales.paymentBreakdown).length ? Object.entries(todaySales.paymentBreakdown).map(([method, amount]) => <span key={method}>{method.toUpperCase()}: KSh {amount.toLocaleString()}</span>) : <span>—</span>}</div>
            {todaySales.unclassified.length > 0 && <p className="dashboard-inline-error">{todaySales.unclassified.length} POS order(s) could not be classified.</p>}
            <small>Updated {salesUpdatedAt?.toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi' }) || '—'} (Africa/Nairobi)</small>
          </>}
        </section>
        <section className="dashboard-card stock-movements-card">
          <div className="card-header"><h3>Recent Stock Movements</h3></div>
          {movementsError ? <RequestState error={movementsError} resource="recent stock movements" onRetry={() => setActivityRetry((current) => current + 1)} /> : movementsLoading ? <RequestState loading loadingMessage="Loading stock movements..." /> : stockMovements.length === 0 ? <RequestState isEmpty emptyMessage={`No stock records yet for ${actor?.shop?.name || 'all shops'}. Stock appears here after a transfer or when you add stock.`} /> : <div className="table-container"><table className="orders-table"><thead><tr><th>Time</th><th>Product</th>{superAdmin && <th>Shop</th>}<th>Change</th><th>Type</th><th>Stock</th><th>Note / who</th></tr></thead><tbody>{stockMovements.map((movement) => {
            const date = movement.createdAt?.toDate ? movement.createdAt.toDate() : new Date(movement.createdAt || 0);
            return <tr key={movement.id}><td>{Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-KE')}</td><td><a href={`/product/?pid=${encodeURIComponent(movement.productId || '')}`}>{movement.productName || movement.productId || 'Product'}</a></td>{superAdmin && <td>{movement.shopDisplayName || '—'}</td>}<td>{Number(movement.change) > 0 ? '+' : ''}{movement.change}</td><td>{movement.type || '—'}</td><td>{movement.previousQty} → {movement.newQty}</td><td>{movement.note || '—'}{movement.createdBy ? ` · ${movement.createdBy}` : ''}</td></tr>;
          })}</tbody></table></div>}
        </section>
      </div>

      <div className="dashboard-grid">
        {/* Recent Orders */}
        <div className="dashboard-card orders-card">
          <div className="card-header">
            <h3>Recent Orders</h3>
            <button 
              className="view-all-btn"
              onClick={() => onNavigateToTab && onNavigateToTab("orders")}
            >
              View All <FiArrowRight size={14} />
            </button>
          </div>
          <div className="table-container">
            {recentOrdersError ? <RequestState error={recentOrdersError} resource="recent orders" onRetry={() => setActivityRetry((current) => current + 1)} /> : recentOrdersLoading ? <RequestState loading loadingMessage="Loading recent orders..." /> : recentOrders.length > 0 ? (
              <table className="orders-table">
                <thead>
                  <tr>
                    <th>Order ID</th>
                    <th>Customer</th>
                    <th>Shop</th>
                    <th>Date</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map(order => (
                    <tr key={order.id}>
                      <td className="order-id">{order.id}</td>
                      <td>{order.customer}</td>
                      <td>{order.shopDisplayName || '—'}</td>
                      <td>{order.date}</td>
                      <td>{order.total}</td>
                      <td>
                        <span className={`status-badge ${order.status.toLowerCase()}`}>
                          {order.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <RequestState isEmpty emptyMessage="No orders yet for this shop." />
            )}
          </div>
        </div>

        {/* Top Products & Alerts */}
        <div className="dashboard-side">
          {/* Top Products */}
          <div className="dashboard-card products-card">
            <div className="card-header">
              <h3>Top Selling Products</h3>
              <button className="view-all-btn">
                <FiEye size={14} />
              </button>
            </div>
            {topProducts.length > 0 ? (
              <ul className="top-products-list">
                {topProducts.map(product => (
                  <li key={product.id}>
                    <div className="product-info">
                      <h4>{product.name}</h4>
                      <p>{product.sales} Sales</p>
                    </div>
                    <div className="product-revenue">{product.revenue}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-state">No product sales data available</div>
            )}
          </div>

          {/* Alerts */}
          <div className="dashboard-card alerts-card">
            <div className="card-header">
              <h3>Alerts</h3>
            </div>
            {alerts.length > 0 ? (
              <ul className="alerts-list">
                {alerts.map(alert => (
                  <li key={alert.id} className={`alert-item ${alert.type}`}>
                    <FiAlertCircle size={16} />
                    <span>{alert.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-state">No alerts at this time</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// Add the default prop to prevent errors if the prop isn't passed
Dashboard.defaultProps = {
  onNavigateToTab: () => console.log('Navigation handler not provided to Dashboard')
};

export default Dashboard;
