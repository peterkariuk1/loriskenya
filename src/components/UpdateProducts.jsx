import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { db } from '../../firebase/firebaseConfig';
import { auth } from '../../firebase/firebaseConfig';
import {
  collection,
  deleteDoc,
  getDocs,
  doc,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore';
import '../styles/update.css';
import { FiSearch, FiEdit, FiTrash2, FiAlertTriangle, FiPrinter } from 'react-icons/fi';
import { getStockQuantity, getStockLabel } from '../utils/inventory';
import { invalidateProducts } from '../data/productStore.js';
import ProductEditModal from './ProductEditModal.jsx';
import ProductPrintDialog from './ProductPrintDialog.jsx';
import { canPrintProducts, isSuperAdmin, productPermissions } from '../utils/adminAccess.js';
import { buildPrintModel } from '../utils/productPrintModel.js';
import { getProductPrintFilename, renderProductPrintHtml } from '../utils/productPrintRenderer.js';
import { printHtmlInIframe } from '../utils/printHtmlInIframe.js';
import StockTransferPanel from './StockTransferPanel.jsx';

const movementDate = (value) => {
  if (!value) return new Date(0);
  if (typeof value.toDate === 'function') return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
};

const formatMovementDate = (value) => {
  const date = movementDate(value);
  return date.getTime() ? date.toLocaleString('en-KE') : 'Pending';
};

const printCountSummary = (model) => {
  const productLabel = model.productCount === 1 ? 'product' : 'products';
  return model.productCount === model.rowCount
    ? `${model.productCount} ${productLabel} will be printed.`
    : `${model.productCount} ${productLabel} across ${model.rowCount} product/shop rows will be printed.`;
};

function UpdateProducts({ onAddProduct, actor }) {
  const [products, setProducts] = useState([]);
  const [filteredProducts, setFilteredProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [editTarget, setEditTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [actionMessage, setActionMessage] = useState(null);
  const [activeCategory, setActiveCategory] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [stockForm, setStockForm] = useState({ type: 'Restock/Add', amount: '', note: '' });
  const [movements, setMovements] = useState([]);
  const [movementFilter, setMovementFilter] = useState('all');
  const [movementSearch, setMovementSearch] = useState('');
  const [movementLoading, setMovementLoading] = useState(false);
  const [movementError, setMovementError] = useState('');
  const [movementSaveError, setMovementSaveError] = useState('');
  const [movementSaving, setMovementSaving] = useState(false);
  const [movementCursor, setMovementCursor] = useState(null);
  const [movementHasMore, setMovementHasMore] = useState(false);
  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  const [printShops, setPrintShops] = useState([]);
  const [printShopsLoading, setPrintShopsLoading] = useState(false);
  const [printShopsError, setPrintShopsError] = useState('');
  const [printLoading, setPrintLoading] = useState(false);
  const [printError, setPrintError] = useState('');
  const [printSummary, setPrintSummary] = useState('');
  const [printPreviewLoading, setPrintPreviewLoading] = useState(false);
  const [printPreviewError, setPrintPreviewError] = useState('');
  const [printStockNotice, setPrintStockNotice] = useState('');
  const [printEmptyMessage, setPrintEmptyMessage] = useState('');
  const printStockCache = useRef(new Map());
  const printPreviewRequest = useRef(0);

  const filteredMovements = useMemo(() => movements.filter((movement) => (
    (movementFilter === 'all' || movement.type === movementFilter)
    && (!movementSearch.trim() || String(movement.note || '').toLowerCase().includes(movementSearch.trim().toLowerCase()))
  )), [movements, movementFilter, movementSearch]);

  const categories = useMemo(
    () => [...new Set(products.map((product) => product.category))].filter(Boolean),
    [products]
  );
  const permissions = productPermissions(actor?.profile, actor?.shop);
  const canPrint = canPrintProducts(actor?.profile, actor?.shop);
  const superAdmin = isSuperAdmin(actor?.profile);
  const canManageStock = superAdmin || permissions.editStock;
  const canPrintStock = superAdmin || permissions.editStock;
  const printActor = useMemo(() => ({
    firebaseUser: actor?.firebaseUser,
    profile: actor?.profile,
    shop: actor?.shop,
  }), [actor?.firebaseUser, actor?.profile, actor?.shop]);

  const getPrintStockData = useCallback(async (options) => {
    const includeStock = canPrintStock && options.includeStock === true;
    const includeShop = canPrintStock && (
      options.includeShop === true
      || (!superAdmin && includeStock)
      || (superAdmin && options.shopId === 'all' && includeStock)
    );
    if (!includeStock && !includeShop) {
      return { rows: [], documentCount: 0, queried: false };
    }

    const shopId = superAdmin ? (options.shopId || 'all') : actor?.shop?.id;
    if (!superAdmin && !shopId) {
      throw new Error('Your assigned shop could not be verified. No stock was requested.');
    }

    const cacheKey = superAdmin && shopId === 'all' ? 'all' : String(shopId);
    if (printStockCache.current.has(cacheKey)) return printStockCache.current.get(cacheKey);

    const stockCollection = collection(db, 'shop_stock');
    const stockQuery = superAdmin && shopId === 'all'
      ? stockCollection
      : query(stockCollection, where('shopId', '==', shopId));
    const stockPromise = getDocs(stockQuery)
      .then((snapshot) => ({
        rows: snapshot.docs.map((stockDoc) => ({
          id: stockDoc.id,
          ...stockDoc.data(),
        })),
        documentCount: snapshot.size,
        queried: true,
      }))
      .catch((error) => {
        if (printStockCache.current.get(cacheKey) === stockPromise) {
          printStockCache.current.delete(cacheKey);
        }
        throw error;
      });
    printStockCache.current.set(cacheKey, stockPromise);
    return stockPromise;
  }, [actor?.shop?.id, canPrintStock, superAdmin]);

  const openPrintDialog = async () => {
    if (loading) return;
    setPrintDialogOpen(true);
    setPrintError('');
    setPrintSummary('');
    setPrintPreviewError('');
    setPrintStockNotice('');
    setPrintEmptyMessage('');
    setPrintPreviewLoading(false);
    printStockCache.current.clear();
    printPreviewRequest.current += 1;
    setPrintShopsError('');
    if (!superAdmin) {
      setPrintShops(actor?.shop ? [actor.shop] : []);
      return;
    }

    setPrintShopsLoading(true);
    try {
      const snapshot = await getDocs(collection(db, 'shops'));
      setPrintShops(snapshot.docs.map((shopDoc) => ({ id: shopDoc.id, ...shopDoc.data() })));
    } catch (error) {
      console.error('Unable to load shops for product printing:', error);
      setPrintShopsError(`Could not load the shop list (${error.code || 'unknown error'}).`);
    } finally {
      setPrintShopsLoading(false);
    }
  };

  const closePrintDialog = () => {
    if (printLoading) return;
    setPrintDialogOpen(false);
    setPrintShops([]);
    setPrintShopsError('');
    setPrintError('');
    setPrintSummary('');
    setPrintPreviewError('');
    setPrintStockNotice('');
    setPrintEmptyMessage('');
    setPrintPreviewLoading(false);
    printPreviewRequest.current += 1;
    printStockCache.current.clear();
  };

  const previewPrint = useCallback(async (options) => {
    const requestId = ++printPreviewRequest.current;
    setPrintPreviewLoading(true);
    setPrintPreviewError('');
    setPrintError('');

    try {
      const stockData = await getPrintStockData(options);
      const model = buildPrintModel({
        products,
        stockRows: stockData.rows,
        shops: superAdmin ? printShops : (printActor.shop ? [printActor.shop] : []),
        options,
        actor: printActor,
      });
      if (requestId !== printPreviewRequest.current) return;
      const previewDataSummary = stockData.queried
        ? `Preview data: ${products.length} loaded products, stock query returned ${stockData.documentCount} docs.`
        : `Preview data: ${products.length} loaded products; stock was not queried.`;
      setPrintSummary(`${printCountSummary(model)} ${previewDataSummary}`);
      setPrintStockNotice(model.stockNotice);
      setPrintEmptyMessage(model.rowCount ? '' : model.emptyMessage);
    } catch (error) {
      if (requestId !== printPreviewRequest.current) return;
      console.error('Unable to calculate product print preview:', error);
      setPrintPreviewError(`Could not calculate the print count (${error.code || error.message || 'unknown error'}).`);
      setPrintSummary('');
      setPrintStockNotice('');
      setPrintEmptyMessage('');
    } finally {
      if (requestId === printPreviewRequest.current) setPrintPreviewLoading(false);
    }
  }, [getPrintStockData, printActor, printShops, products, superAdmin]);

  const prepareAndPrint = async (options) => {
    if (printLoading || !canPrint) return;
    setPrintLoading(true);
    setPrintError('');

    try {
      const productsSnapshot = await getDocs(collection(db, 'products'));
      const stockData = await getPrintStockData(options);

      const freshProducts = productsSnapshot.docs.map((productDoc) => ({
        id: productDoc.id,
        ...productDoc.data(),
      }));
      const model = buildPrintModel({
        products: freshProducts,
        stockRows: stockData.rows,
        shops: superAdmin ? printShops : (printActor.shop ? [printActor.shop] : []),
        options,
        actor: {
          ...printActor,
          displayName: printActor.firebaseUser?.displayName || printActor.profile?.displayName,
          printedAt: new Date(),
        },
      });

      const productReadCount = productsSnapshot.size;
      const stockReadCount = stockData.documentCount;
      const shopReadCount = superAdmin ? printShops.length : 0;
      setPrintSummary(
        `${printCountSummary(model)} Reads: ${productReadCount} product docs, `
        + (stockData.queried ? `${stockReadCount} stock docs` : 'no stock query')
        + (superAdmin ? `, ${shopReadCount} shop docs for the selector` : '')
        + '.'
      );
      setPrintStockNotice(model.stockNotice);
      setPrintEmptyMessage(model.rowCount ? '' : model.emptyMessage);

      if (!model.rowCount) {
        return;
      }

      const html = renderProductPrintHtml(model);
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      await printHtmlInIframe({ html, filename: getProductPrintFilename(model) });
    } catch (error) {
      console.error('Unable to prepare product print:', error);
      setPrintError(`Could not prepare the print (${error.code || error.message || 'unknown error'}).`);
    } finally {
      setPrintLoading(false);
    }
  };

  // Fetch products on component mount
  useEffect(() => {
    const fetchProducts = async () => {
      try {
        setLoading(true);
        const productsQuery = query(collection(db, 'products'), orderBy('name'));
        const querySnapshot = await getDocs(productsQuery);

        const productsData = querySnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));

        setProducts(productsData);
        setFilteredProducts(productsData);
        setLoading(false);
      } catch (err) {
        console.error("Error fetching products:", err);
        setError("Failed to load products. Please try again.");
        setLoading(false);
      }
    };

    fetchProducts();
  }, []);

  // Filter products when search term or category changes
  useEffect(() => {
    let result = products;

    // Filter by category
    if (activeCategory !== 'all') {
      result = result.filter(product => product.category === activeCategory);
    }

    // Filter by search term
    if (searchTerm) {
      const lowercaseTerm = searchTerm.toLowerCase();
      result = result.filter(product =>
        product.name.toLowerCase().includes(lowercaseTerm) ||
        product.category?.toLowerCase().includes(lowercaseTerm) ||
        product.description?.toLowerCase().includes(lowercaseTerm)
      );
    }

    setFilteredProducts(result);
  }, [searchTerm, activeCategory, products]);

  const handleProductSaved = (updatedProduct) => {
    invalidateProducts();
    setProducts((current) => current.map((product) => (
      product.id === updatedProduct.id ? updatedProduct : product
    )));
    setEditTarget(null);
    setActionMessage({ type: 'success', text: `Saved changes to ${updatedProduct.name}.` });
  };

  const openDeleteDialog = (product) => {
    setDeleteError('');
    setDeleteTarget(product);
  };

  const closeDeleteDialog = () => {
    if (!deleting) setDeleteTarget(null);
  };

  // Deletes only the product document; sales and orders keep their own item names and prices.
  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteDoc(doc(db, 'products', deleteTarget.id));
      invalidateProducts();
      setProducts((current) => current.filter((product) => product.id !== deleteTarget.id));
      setActionMessage({ type: 'success', text: `Deleted ${deleteTarget.name}.` });
      setDeleteTarget(null);
    } catch (err) {
      console.error('Error deleting product:', err);
      setDeleteError(`Could not delete this product (${err.code || 'unknown-error'}). Nothing was changed.`);
    } finally {
      setDeleting(false);
    }
  };

  const loadMovements = async (product, cursor = null, replace = true) => {
    setMovementLoading(true);
    try {
      const movementConstraints = [
        where('productId', '==', product.id),
        ...(!superAdmin && actor?.shop?.id ? [where('shopId', '==', actor.shop.id)] : []),
        orderBy('createdAt', 'desc'),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(50),
      ];
      const snapshot = await getDocs(query(collection(db, 'stock_movements'), ...movementConstraints));
      const loadedMovements = snapshot.docs.map((movementDoc) => ({
        id: movementDoc.id,
        ...movementDoc.data(),
      }));
      setMovements((current) => replace ? loadedMovements : [...current, ...loadedMovements]);
      setMovementCursor(snapshot.docs[snapshot.docs.length - 1] || null);
      setMovementHasMore(snapshot.docs.length === 50);
    } catch (error) {
      if (error.code !== 'failed-precondition') {
        setMovementError(`Unable to load stock history (${error.code || 'unknown-error'}).`);
        return;
      }
      try {
        const fallbackSnapshot = await getDocs(query(
          collection(db, 'stock_movements'),
          where('productId', '==', product.id),
          ...(!superAdmin && actor?.shop?.id ? [where('shopId', '==', actor.shop.id)] : []),
          limit(50)
        ));
        const fallbackMovements = fallbackSnapshot.docs.map((movementDoc) => ({
          id: movementDoc.id,
          ...movementDoc.data(),
        }));
        fallbackMovements.sort((left, right) => (
          movementDate(right.createdAt).getTime() - movementDate(left.createdAt).getTime()
        ));
        setMovements(fallbackMovements);
        setMovementCursor(null);
        setMovementHasMore(false);
        setMovementError(
          `History loaded without server ordering (${error.code}). ` +
          'Create a composite index on stock_movements: productId ASC, createdAt DESC.'
        );
      } catch (fallbackError) {
        setMovementError(`Unable to load stock history (${fallbackError.code || 'unknown-error'}).`);
      }
    } finally {
      setMovementLoading(false);
    }
  };

  const openStockModal = async (product) => {
    setSelectedProduct(product);
    setStockModalOpen(true);
    setStockForm({ type: 'Restock/Add', amount: '', note: '' });
    setMovementFilter('all');
    setMovementSearch('');
    setMovementError('');
    setMovementSaveError('');
    if (canManageStock) {
      await loadMovements(product);
    } else {
      setMovements([]);
      setMovementLoading(false);
    }
  };

  const closeStockModal = () => {
    if (movementSaving) return;
    setStockModalOpen(false);
    setSelectedProduct(null);
  };

  const handleStockAdjustment = async (event) => {
    event.preventDefault();
    const amount = Number(stockForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setMovementSaveError('Enter an amount greater than zero.');
      return;
    }
    if (!selectedProduct) return;

    const previousQty = getStockQuantity(selectedProduct);
    const change = stockForm.type === 'Restock/Add' ? amount : -amount;
    const newQty = Math.max(0, previousQty + change);
    if (stockForm.type === 'Remove/Correction' && amount > previousQty) {
      setMovementSaveError('The removal cannot exceed the current quantity.');
      return;
    }

    setMovementSaving(true);
    setMovementSaveError('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'products', selectedProduct.id), {
        stockQuantity: newQty,
        inStock: newQty > 0,
      });
      const movementRef = doc(collection(db, 'stock_movements'));
      batch.set(movementRef, {
        productId: selectedProduct.id,
        productName: selectedProduct.name || '',
        change,
        previousQty,
        newQty,
        type: stockForm.type,
        note: stockForm.note.trim(),
        createdBy: auth.currentUser?.uid || null,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      invalidateProducts();

      const updatedProduct = { ...selectedProduct, stockQuantity: newQty, inStock: newQty > 0 };
      setSelectedProduct(updatedProduct);
      setProducts((current) => current.map((product) => (
        product.id === updatedProduct.id ? updatedProduct : product
      )));
      setMovements((current) => [{
        id: movementRef.id,
        productId: updatedProduct.id,
        productName: updatedProduct.name || '',
        change,
        previousQty,
        newQty,
        type: stockForm.type,
        note: stockForm.note.trim(),
        createdBy: auth.currentUser?.uid || null,
        createdAt: new Date(),
      }, ...current]);
      setStockForm({ type: 'Restock/Add', amount: '', note: '' });
    } catch (error) {
      setMovementSaveError(`Stock update failed (${error.code || 'unknown-error'}). No changes were saved.`);
    } finally {
      setMovementSaving(false);
    }
  };

  // Filter by category
  const handleCategoryFilter = (category) => {
    setActiveCategory(category);
  };

  return (
    <div className="update-products-container">
      <div className="update-header">
        <div className="update-header-title">
          <h2>Update Products</h2>
          <p>Manage your product inventory, prices and availability</p>
        </div>

        <div className="update-actions">
          {onAddProduct && (superAdmin || permissions.editProduct) && (
            <button type="button" className="upload-button" onClick={onAddProduct}>Add Product</button>
          )}
          {canPrint && (
            <button type="button" className="update-action-btn product-print-button" onClick={openPrintDialog} disabled={loading}>
              <FiPrinter aria-hidden="true" /> Print
            </button>
          )}
          <div className="update-search-container">
            <input
              type="text"
              placeholder="Search products..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <FiSearch className="update-search-icon" />
          </div>
        </div>
      </div>

      {actionMessage && (
        <div className={`update-action-message ${actionMessage.type}`} role="status">
          <span>{actionMessage.text}</span>
          <button type="button" onClick={() => setActionMessage(null)} aria-label="Dismiss message">×</button>
        </div>
      )}

      {/* Category filters */}
      <div className="update-category-filters">
        <button
          className={activeCategory === 'all' ? 'active' : ''}
          onClick={() => handleCategoryFilter('all')}
        >
          All Products
        </button>
        {categories.map(category => (
          <button
            key={category}
            className={activeCategory === category ? 'active' : ''}
            onClick={() => handleCategoryFilter(category)}
          >
            {category}
          </button>
        ))}
      </div>

      {/* Products table or grid */}
      {loading ? (
        <div className="update-loading-state">Loading products...</div>
      ) : error ? (
        <div className="update-error-state">{error}</div>
      ) : filteredProducts.length === 0 ? (
        <div className="update-empty-state">
          <p>No products found matching your criteria</p>
        </div>
      ) : (
        <div className="update-table-container">
          <table className="update-products-table">
            <thead>
              <tr>
                <th>Image</th>
                <th>Name</th>
                <th>Category</th>
                <th>Price</th>
                {canManageStock && <th>Stock Status</th>}
                {canManageStock && <th>Quantity</th>}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map(product => (
                <tr
                  key={product.id}
                  onClick={() => openStockModal(product)}
                >
                  <td className="update-product-image">
                    {product.image ? (
                      <img src={product.image} alt={product.name} />
                    ) : (
                      <div className="update-no-image">No Image</div>
                    )}
                  </td>
                  <td className="update-product-name">
                    <div>{product.name}</div>
                    <span className="update-product-id">{product.id}</span>
                    {!String(product.description || "").trim() && (
                      <span className="no-description-badge" title="Add a description: it is shown on the product page and used for search engines">
                        no description
                      </span>
                    )}
                  </td>
                  <td>{product.category || 'Uncategorized'}</td>
                  <td>{`KSh ${parseFloat(product.price).toLocaleString()}`}</td>
                  {canManageStock && (
                    <td>
                      <span className={`update-status-badge ${getStockQuantity(product) > 0 ? 'in-stock' : 'out-stock'}`}>
                        {getStockLabel(product)}
                      </span>
                    </td>
                  )}
                  {canManageStock && <td>{`${Number(product.stockQuantity) || 0} units`}</td>}
                  <td className="update-actions-cell" onClick={(event) => event.stopPropagation()}>
                    {(superAdmin || permissions.editProduct) && <button
                      type="button"
                      className="update-action-btn update-edit-btn"
                      onClick={() => setEditTarget(product)}
                      disabled={deleting}
                      aria-label={`Edit ${product.name}`}
                    >
                      <FiEdit /> Edit
                    </button>}
                    {superAdmin && <button
                      type="button"
                      className="update-action-btn update-delete-btn"
                      onClick={() => openDeleteDialog(product)}
                      disabled={deleting}
                      aria-label={`Delete ${product.name}`}
                    >
                      <FiTrash2 /> Delete
                    </button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editTarget && (
        <ProductEditModal
          product={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={handleProductSaved}
        />
      )}

      {deleteTarget && (
        <div className="update-modal-backdrop" onClick={closeDeleteDialog}>
          <div
            className="update-delete-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-product-title"
            aria-describedby="delete-product-warning"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="update-modal-header">
              <FiAlertTriangle className="update-warning-icon" aria-hidden="true" />
              <h3 id="delete-product-title">Delete product</h3>
            </div>
            <div className="update-modal-content">
              <p id="delete-product-warning">Delete {deleteTarget.name}? This cannot be undone.</p>
              <p className="update-delete-note">Past sales and orders keep their own name and price.</p>
              {deleteError && <p className="update-delete-warning" role="alert">{deleteError}</p>}
            </div>
            <div className="update-modal-actions">
              <button type="button" className="update-cancel-btn" onClick={closeDeleteDialog} disabled={deleting}>Cancel</button>
              <button type="button" className="update-delete-confirm-btn" onClick={handleDelete} disabled={deleting}>
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {stockModalOpen && selectedProduct && (
        <div className="update-modal-backdrop" onClick={closeStockModal}>
          <div className="stock-trace-modal" onClick={(event) => event.stopPropagation()}>
            <div className="update-modal-header">
              {selectedProduct.image && <img src={selectedProduct.image} alt="" />}
              <div>
                <h3>{selectedProduct.name}</h3>
                <p>{selectedProduct.category || 'Uncategorized'} · KSh {Number(selectedProduct.price || 0).toLocaleString()}</p>
                {canManageStock && <strong>{getStockQuantity(selectedProduct)} units · {getStockLabel(selectedProduct)}</strong>}
              </div>
              <button type="button" className="update-modal-close" onClick={closeStockModal} aria-label="Close stock details">×</button>
            </div>
            <div className="update-modal-content">
              {canManageStock && (
                <form className="stock-adjustment-form" onSubmit={handleStockAdjustment}>
                  <h4>Adjust quantity</h4>
                  <label>Type
                    <select value={stockForm.type} onChange={(event) => setStockForm({ ...stockForm, type: event.target.value })}>
                      <option>Restock/Add</option>
                      <option>Remove/Correction</option>
                    </select>
                  </label>
                  <label>Amount
                    <input type="number" min="1" step="1" value={stockForm.amount} onChange={(event) => setStockForm({ ...stockForm, amount: event.target.value })} required />
                  </label>
                  <label>Note (optional)
                    <input type="text" value={stockForm.note} onChange={(event) => setStockForm({ ...stockForm, note: event.target.value })} />
                  </label>
                  {movementSaveError && <p className="update-stock-error" role="alert">{movementSaveError}</p>}
                  <button type="submit" className="update-action-btn update-save-btn" disabled={movementSaving}>
                    {movementSaving ? 'Saving...' : 'Save adjustment'}
                  </button>
                </form>
              )}

              {canManageStock && <StockTransferPanel product={selectedProduct} actor={actor} />}

              {canManageStock && (
                <div className="stock-history">
                  <div className="stock-history-heading"><h4>Stock history</h4><span>Latest 50</span></div>
                  <div className="stock-history-filters">
                    <select value={movementFilter} onChange={(event) => setMovementFilter(event.target.value)}>
                      <option value="all">All types</option>
                      <option value="Restock/Add">Restock/Add</option>
                      <option value="Remove/Correction">Remove/Correction</option>
                      <option value="sale">Sale</option>
                      <option value="transfer_out">Transfer out</option>
                      <option value="transfer_in">Transfer in</option>
                    </select>
                    <input type="search" placeholder="Search notes" value={movementSearch} onChange={(event) => setMovementSearch(event.target.value)} />
                  </div>
                  {movementError && <p className="update-stock-error" role="alert">{movementError}</p>}
                  {movementLoading ? <p>Loading history...</p> : filteredMovements.length === 0 ? <p>No stock movements recorded.</p> : (
                    <div className="inventory-movement-list">
                      {filteredMovements.map((movement) => (
                        <div className="inventory-movement" key={movement.id}>
                          <strong>{movement.change > 0 ? '+' : ''}{movement.change}</strong>
                          <div><strong>{movement.type}</strong><span>{movement.note || 'No note'}</span></div>
                          <span>{formatMovementDate(movement.createdAt)}</span>
                          <span>{movement.previousQty} → {movement.newQty}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {movementHasMore && movementCursor && (
                    <button type="button" className="admin-back-button" onClick={() => loadMovements(selectedProduct, movementCursor, false)}>Load more</button>
                  )}
                </div>
              )}
              {!canManageStock && (
                <p className="stock-history-permission-note">Stock details are available to users with stock-management permission.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {printDialogOpen && (
        <ProductPrintDialog
          actor={{ ...printActor, permissions }}
          shops={printShops}
          shopsLoading={printShopsLoading}
          shopsError={printShopsError}
          loading={printLoading}
          previewLoading={printPreviewLoading}
          previewError={printPreviewError}
          error={printError}
          summary={printSummary}
          stockNotice={printStockNotice}
          emptyMessage={printEmptyMessage}
          onClose={closePrintDialog}
          onPreview={previewPrint}
          onPrepare={prepareAndPrint}
        />
      )}
    </div>
  );
}

export default UpdateProducts;
