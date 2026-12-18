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
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
} from 'firebase/firestore';
import '../styles/update.css';
import { FiSearch, FiEdit, FiTrash2, FiAlertTriangle, FiPrinter } from 'react-icons/fi';
import { getStockQuantity, getStockLabel } from '../utils/inventory';
import { buildInventoryViewProducts, buildShopStockBreakdown } from '../utils/shopInventory.js';
import { invalidateProducts } from '../data/productStore.js';
import { applyStockAddInTransaction, applyStockRemovalInTransaction } from '../data/stockService.js';
import ProductEditModal from './ProductEditModal.jsx';
import ProductPrintDialog from './ProductPrintDialog.jsx';
import { canPrintProducts, isSuperAdmin, productPermissions } from '../utils/adminAccess.js';
import { buildPrintModel } from '../utils/productPrintModel.js';
import { getProductPrintFilename, renderProductPrintHtml } from '../utils/productPrintRenderer.js';
import { printHtmlInIframe } from '../utils/printHtmlInIframe.js';
import StockTransferPanel from './StockTransferPanel.jsx';
import RequestState from './RequestState.js';
import StockConfirmDialog from './StockConfirmDialog.jsx';
import { buildStockChangeSummary } from '../utils/stockConfirmation.js';
import { getShopDisplayName } from '../utils/shopLabels.js';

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
  const [stockRows, setStockRows] = useState([]);
  const [inventoryShops, setInventoryShops] = useState([]);
  const [existingShopIds, setExistingShopIds] = useState(new Set());
  const [stockScopeShopId, setStockScopeShopId] = useState('all');
  const [stockAdjustmentShopId, setStockAdjustmentShopId] = useState('');
  const [filteredProducts, setFilteredProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [editTarget, setEditTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [actionMessage, setActionMessage] = useState(null);
  const [activeCategory, setActiveCategory] = useState('all');
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [stockForm, setStockForm] = useState({ type: 'Restock/Add', amount: '', note: '' });
  const [movements, setMovements] = useState([]);
  const [movementFilter, setMovementFilter] = useState('all');
  const [movementSearch, setMovementSearch] = useState('');
  const [movementLoading, setMovementLoading] = useState(false);
  const [movementError, setMovementError] = useState('');
  const [movementSaveError, setMovementSaveError] = useState('');
  const [movementSaving, setMovementSaving] = useState(false);
  const [stockConfirmation, setStockConfirmation] = useState(null);
  const [movementCursor, setMovementCursor] = useState(null);
  const [movementHasMore, setMovementHasMore] = useState(false);
  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  const [printShops, setPrintShops] = useState([]);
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
  const stockOperationRef = useRef(null);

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
  const inventoryProducts = useMemo(() => buildInventoryViewProducts(products, stockRows, {
    actor,
    selectedShopId: stockScopeShopId,
  }), [actor, products, stockRows, stockScopeShopId]);
  const selectedProduct = inventoryProducts.find((product) => product.id === selectedProductId) || null;
  const selectedProductDocument = products.find((product) => product.id === selectedProductId) || null;
  const transferProduct = selectedProduct && selectedProductDocument
    ? { ...selectedProduct, stockQuantity: getStockQuantity(selectedProductDocument) }
    : selectedProduct;
  const activeAdjustmentShopId = superAdmin
    ? (stockScopeShopId === 'all' ? stockAdjustmentShopId : stockScopeShopId)
    : actor?.shop?.id || '';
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
    setPrintShops(inventoryShops);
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

  // Load each inventory scope once, then merge shop stock into the product list.
  useEffect(() => {
    let active = true;
    const fetchProducts = async () => {
      try {
        setLoading(true);
        setError(null);
        const productsQuery = query(collection(db, 'products'), orderBy('name'));
        const stockQuery = superAdmin
          ? getDocs(collection(db, 'shop_stock'))
          : canManageStock && actor?.shop?.id
            ? getDocs(query(collection(db, 'shop_stock'), where('shopId', '==', actor.shop.id)))
            : Promise.resolve(null);
        const shopsQuery = superAdmin ? getDocs(query(collection(db, 'shops'), orderBy('name'))) : Promise.resolve(null);
        const [querySnapshot, stockSnapshot, shopsSnapshot] = await Promise.all([
          getDocs(productsQuery),
          stockQuery,
          shopsQuery,
        ]);

        const productsData = querySnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        const nextStockRows = stockSnapshot?.docs.map((stockDoc) => ({
          id: stockDoc.id,
          ...stockDoc.data(),
        })) || [];
        const nextShops = shopsSnapshot?.docs.map((shopDoc) => ({
          id: shopDoc.id,
          ...shopDoc.data(),
        })) || (actor?.shop ? [actor.shop] : []);
        if (!active) return;
        setProducts(productsData);
        setStockRows(nextStockRows);
        setInventoryShops(nextShops);
        setExistingShopIds(new Set(nextShops.map((shop) => shop.id)));
        setStockAdjustmentShopId((current) => (
          current || nextShops.find((shop) => shop.isMain)?.id || nextShops[0]?.id || ''
        ));
        setLoading(false);
      } catch (err) {
        if (!active) return;
        console.error("Error fetching products:", err);
        setError(err);
        setLoading(false);
      }
    };

    fetchProducts();
    return () => { active = false; };
  }, [actor?.shop, actor?.shop?.id, canManageStock, loadAttempt, superAdmin]);

  // Filter products when search term or category changes
  useEffect(() => {
    let result = inventoryProducts;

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
  }, [searchTerm, activeCategory, inventoryProducts]);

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
    setMovementError('');
    const historyShopId = superAdmin
      ? (stockScopeShopId === 'all' ? '' : stockScopeShopId)
      : actor?.shop?.id || '';
    try {
      const movementConstraints = [
        where('productId', '==', product.id),
        ...(historyShopId ? [where('shopId', '==', historyShopId)] : []),
        orderBy('createdAt', 'desc'),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(50),
      ];
      const snapshot = await getDocs(query(collection(db, 'stock_movements'), ...movementConstraints));
      const loadedMovements = snapshot.docs.map((movementDoc) => ({
        id: movementDoc.id,
        ...movementDoc.data(),
      }));
      console.info('[StockHistory] query succeeded', {
        productId: product.id,
        shopId: historyShopId || 'all',
        resultCount: loadedMovements.length,
        hasMore: loadedMovements.length === 50,
      });
      setMovements((current) => replace ? loadedMovements : [...current, ...loadedMovements]);
      setMovementCursor(snapshot.docs[snapshot.docs.length - 1] || null);
      setMovementHasMore(snapshot.docs.length === 50);
      setMovementError('');
    } catch (error) {
      console.error('[StockHistory] query failed', {
        productId: product.id,
        shopId: historyShopId || 'all',
        collection: 'stock_movements',
        filters: { productId: product.id, ...(historyShopId ? { shopId: historyShopId } : {}) },
        orderBy: { field: 'createdAt', direction: 'desc' },
        limit: 50,
        code: error?.code || 'unknown-error',
        message: error?.message || String(error),
        indexUrl: error?.message?.match(/https:\/\/console\.firebase\.google\.com\/[^\s)]+/)?.[0] || null,
        cursor: cursor?.id || null,
        error,
      });
      setMovementError(error);
    } finally {
      setMovementLoading(false);
    }
  };

  const handleTransferComplete = ({ productId, sourceShopId, destinationShopId, sourceQuantity, destinationQuantity }) => {
    setStockRows((current) => {
      const rowsById = new Map(current.map((row) => [row.id, row]));
      [
        { shopId: sourceShopId, quantity: sourceQuantity },
        { shopId: destinationShopId, quantity: destinationQuantity },
      ].forEach(({ shopId, quantity }) => {
        const id = `${shopId}__${productId}`;
        const existing = rowsById.get(id);
        rowsById.set(id, {
          ...existing,
          id,
          shopId,
          productId,
          quantity,
        });
      });
      return [...rowsById.values()];
    });
    if (selectedProduct?.id === productId) loadMovements(selectedProduct);
  };

  const openStockModal = async (product) => {
    setSelectedProductId(product.id);
    if (superAdmin && stockScopeShopId === 'all') {
      setStockAdjustmentShopId((current) => (
        current || inventoryShops.find((shop) => shop.isMain)?.id || inventoryShops[0]?.id || ''
      ));
    }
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
    setSelectedProductId(null);
  };

  const handleStockAdjustment = (event) => {
    event.preventDefault();
    const amount = Number(stockForm.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setMovementSaveError('Enter a whole-number amount greater than zero.');
      return;
    }
    if (!selectedProduct) return;
    if (!activeAdjustmentShopId) {
      setMovementSaveError('Choose a shop before adjusting stock.');
      return;
    }

    const currentQuantity = stockRows.find((row) => row.productId === selectedProduct.id
      && row.shopId === activeAdjustmentShopId)?.quantity || 0;
    const shop = inventoryShops.find((item) => item.id === activeAdjustmentShopId) || actor?.shop;
    const confirmation = buildStockChangeSummary({
      type: stockForm.type === 'Restock/Add' ? 'add' : 'remove',
      product: selectedProduct,
      shop,
      quantity: amount,
      before: currentQuantity,
      note: stockForm.note,
      actorName: actor?.firebaseUser?.displayName
        || actor?.profile?.name
        || actor?.profile?.email
        || auth.currentUser?.email
        || 'Admin',
    });
    stockOperationRef.current = doc(collection(db, 'stock_movements'));
    setStockConfirmation(confirmation);
  };

  const performStockAdjustment = async () => {
    const amount = Number(stockForm.amount);
    if (!selectedProduct || !activeAdjustmentShopId) {
      throw new Error('The product or shop selection is no longer available.');
    }
    const change = stockForm.type === 'Restock/Add' ? amount : -amount;
    setMovementSaving(true);
    setMovementSaveError('');
    let operationStage = 'reading the product and shop stock';
    let transactionAttempt = 0;
    let transactionReadDiagnostics = null;
    let transactionWriteDiagnostics = null;
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error('Your sign-in session could not be verified.');
      const productRef = doc(db, 'products', selectedProduct.id);
      const stockRef = doc(db, 'shop_stock', `${activeAdjustmentShopId}__${selectedProduct.id}`);
      const movementRef = stockOperationRef.current;
      if (!movementRef) throw new Error('The stock confirmation has expired. Review the change again.');
      const shopName = inventoryShops.find((shop) => shop.id === activeAdjustmentShopId)?.name
        || actor?.shop?.name
        || 'Unknown shop';
      const diagnosticContext = {
        uid,
        actorRole: actor?.profile?.role || null,
        actorShopId: actor?.shop?.id || null,
        targetShopId: activeAdjustmentShopId,
        actorShopMatchesTarget: actor?.shop?.id === activeAdjustmentShopId,
        actorShopActive: actor?.shop?.active ?? null,
        actorCanEditStock: actor?.shop?.permissions?.products?.editStock === true,
        productId: selectedProduct.id,
        productPath: `products/${selectedProduct.id}`,
        stockPath: `shop_stock/${activeAdjustmentShopId}__${selectedProduct.id}`,
        movementPath: `stock_movements/${movementRef.id}`,
        operationType: stockForm.type,
        change,
      };
      console.info('[StockAdjustment] starting transaction', diagnosticContext);
      const result = await runTransaction(db, async (transaction) => {
        transactionAttempt += 1;
        operationStage = 'reading product and shop stock in transaction';
        const [productSnapshot, stockSnapshot] = await Promise.all([
          transaction.get(productRef),
          transaction.get(stockRef),
        ]);
        transactionReadDiagnostics = {
          ...diagnosticContext,
          attempt: transactionAttempt,
          productExists: productSnapshot.exists(),
          productHasStockQuantityField: productSnapshot.exists()
            ? Object.prototype.hasOwnProperty.call(productSnapshot.data(), 'stockQuantity')
            : false,
          productRawStockQuantity: productSnapshot.exists()
            ? productSnapshot.data().stockQuantity ?? null
            : null,
          productStockQuantity: productSnapshot.exists()
            ? getStockQuantity(productSnapshot.data())
            : null,
          stockExists: stockSnapshot.exists(),
          stockDocumentShopId: stockSnapshot.exists() ? stockSnapshot.data().shopId : null,
          stockDocumentProductId: stockSnapshot.exists() ? stockSnapshot.data().productId : null,
          stockQuantity: stockSnapshot.exists() ? stockSnapshot.data().quantity : 0,
        };
        console.info('[StockAdjustment] transaction reads completed', transactionReadDiagnostics);
        operationStage = 'validating the product and shop stock';
        if (!productSnapshot.exists()) throw new Error('The product no longer exists.');
        const productTotalBefore = getStockQuantity(productSnapshot.data());
        const previousQty = stockSnapshot.exists() ? Number(stockSnapshot.data().quantity) : 0;
        if (!Number.isSafeInteger(previousQty) || previousQty < 0) {
          throw new Error('The shop stock record has an invalid quantity.');
        }
        if (previousQty !== stockConfirmation?.changes[0]?.before) {
          throw new Error('Shop stock changed after review. Reload the product and review the adjustment again.');
        }
        operationStage = 'preparing transaction writes';
        const timestamp = serverTimestamp();
        const applyAdjustment = change > 0 ? applyStockAddInTransaction : applyStockRemovalInTransaction;
        const stockPlan = applyAdjustment(transaction, {
          productRef,
          stockRef,
          productSnapshot,
          stockSnapshot,
          productId: selectedProduct.id,
          shopId: activeAdjustmentShopId,
          quantity: Math.abs(change),
          operationId: movementRef.id,
          uid,
          timestamp,
        });
        const newQty = stockPlan.nextShopQuantity;
        const productTotalAfter = stockPlan.nextProductTotal;
        transaction.set(movementRef, {
          shopId: activeAdjustmentShopId,
          shopName,
          productId: selectedProduct.id,
          productName: selectedProduct.name || '',
          change,
          previousQty,
          newQty,
          productTotalBefore,
          productTotalAfter,
          type: stockForm.type,
          note: stockForm.note.trim(),
          createdBy: uid,
          createdAt: timestamp,
          operationId: movementRef.id,
        });
        transactionWriteDiagnostics = {
          ...diagnosticContext,
          attempt: transactionAttempt,
          previousShopQuantity: previousQty,
          nextShopQuantity: newQty,
          previousProductTotal: productTotalBefore,
          nextProductTotal: productTotalAfter,
        };
        console.info('[StockAdjustment] transaction writes queued', transactionWriteDiagnostics);
        operationStage = 'committing transaction writes';
        return { previousQty, newQty, productTotalAfter };
      });
      console.info('[StockAdjustment] transaction committed', {
        ...diagnosticContext,
        previousShopQuantity: result.previousQty,
        nextShopQuantity: result.newQty,
        nextProductTotal: result.productTotalAfter,
      });
      invalidateProducts();

      setProducts((current) => current.map((product) => (
        product.id === selectedProduct.id
          ? { ...product, stockQuantity: result.productTotalAfter, inStock: result.productTotalAfter > 0 }
          : product
      )));
      const nextStockRow = {
        id: stockRef.id,
        shopId: activeAdjustmentShopId,
        productId: selectedProduct.id,
        quantity: result.newQty,
      };
      setStockRows((current) => [
        ...current.filter((stock) => stock.id !== stockRef.id),
        nextStockRow,
      ]);
      setMovements((current) => [{
        id: movementRef.id,
        shopId: activeAdjustmentShopId,
        shopName,
        productId: selectedProduct.id,
        productName: selectedProduct.name || '',
        change,
        previousQty: result.previousQty,
        newQty: result.newQty,
        type: stockForm.type,
        note: stockForm.note.trim(),
        createdBy: uid,
        createdAt: new Date(),
      }, ...current]);
      setStockForm({ type: 'Restock/Add', amount: '', note: '' });
      return `Updated ${selectedProduct.name} at ${shopName}: ${result.previousQty} → ${result.newQty} units.`;
    } catch (error) {
      console.error('[StockAdjustment] transaction failed', {
        uid: auth.currentUser?.uid || null,
        actorRole: actor?.profile?.role || null,
        actorShopId: actor?.shop?.id || null,
        targetShopId: activeAdjustmentShopId,
        actorShopMatchesTarget: actor?.shop?.id === activeAdjustmentShopId,
        actorShopActive: actor?.shop?.active ?? null,
        actorCanEditStock: actor?.shop?.permissions?.products?.editStock === true,
        productId: selectedProduct?.id || null,
        stockPath: selectedProduct
          ? `shop_stock/${activeAdjustmentShopId}__${selectedProduct.id}`
          : null,
        operationType: stockForm.type,
        change,
        attemptCount: transactionAttempt,
        stage: operationStage,
        transactionReads: transactionReadDiagnostics,
        transactionWrites: transactionWriteDiagnostics,
        code: error?.code || 'unknown-error',
        message: error?.message || String(error),
      });
      const contextualError = new Error(
        `${error.message || 'The stock operation was rejected.'} Failed while ${operationStage}.`,
      );
      contextualError.code = error.code || 'unknown-error';
      throw contextualError;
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

      {superAdmin && (
        <label className="product-stock-scope">
          <span>Stock scope</span>
          <select
            value={stockScopeShopId}
            onChange={(event) => {
              setStockScopeShopId(event.target.value);
              if (event.target.value !== 'all') setStockAdjustmentShopId(event.target.value);
            }}
            disabled={loading}
          >
            <option value="all">All shops (total across all shops)</option>
            {[...inventoryShops]
              .sort((left, right) => String(left.name || '').localeCompare(String(right.name || '')))
              .map((shop) => <option key={shop.id} value={shop.id}>{shop.name || 'Unnamed shop'}</option>)}
          </select>
        </label>
      )}

      {/* Products table or grid */}
      {loading || error || filteredProducts.length === 0 ? (
        <RequestState
          loading={loading}
          error={error}
          isEmpty={filteredProducts.length === 0}
          resource="products and shop stock"
          loadingMessage="Loading products..."
          emptyMessage={products.length === 0 ? "No products are available yet." : "No products match your search or filters."}
          onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
        />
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
                {canManageStock && (
                  <th>{superAdmin && stockScopeShopId === 'all' ? 'Total across all shops' : 'Quantity'}</th>
                )}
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
              {superAdmin && stockScopeShopId === 'all' && (
                <section className="product-stock-breakdown" aria-label="Stock by shop">
                  <h4>Stock by shop</h4>
                  {buildShopStockBreakdown(selectedProduct.id, stockRows, inventoryShops).map((shop) => (
                    <p key={shop.shopId}>{shop.shopName}: {shop.quantity} units</p>
                  ))}
                </section>
              )}
              {canManageStock && (
                <form className="stock-adjustment-form" onSubmit={handleStockAdjustment}>
                  <h4>Adjust quantity</h4>
                  {superAdmin && stockScopeShopId === 'all' ? (
                    <label>Shop to adjust
                      <select
                        value={stockAdjustmentShopId}
                        onChange={(event) => setStockAdjustmentShopId(event.target.value)}
                        disabled={movementSaving}
                      >
                        <option value="">Choose a shop</option>
                        {inventoryShops.map((shop) => (
                          <option key={shop.id} value={shop.id}>{shop.name || 'Unnamed shop'}</option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p>Stock location: {inventoryShops.find((shop) => shop.id === activeAdjustmentShopId)?.name
                      || actor?.shop?.name
                      || 'Selected shop'}</p>
                  )}
                  <label>Type
                    <select value={stockForm.type} onChange={(event) => setStockForm({ ...stockForm, type: event.target.value })}>
                      <option>Restock/Add</option>
                      <option>Remove/Correction</option>
                    </select>
                  </label>
                  <label>Amount
                    <input type="number" min="1" step="1" value={stockForm.amount} onChange={(event) => setStockForm({ ...stockForm, amount: event.target.value })} required />
                  </label>
                  <details className="stock-adjustment-note">
                    <summary>Note (optional)</summary>
                    <label>
                      <input type="text" value={stockForm.note} onChange={(event) => setStockForm({ ...stockForm, note: event.target.value })} />
                    </label>
                  </details>
                  {movementSaveError && <p className="update-stock-error" role="alert">{movementSaveError}</p>}
                  <button type="submit" className="update-action-btn update-save-btn" disabled={movementSaving}>
                    {movementSaving ? 'Saving...' : 'Save adjustment'}
                  </button>
                </form>
              )}

              {canManageStock && (
                <StockTransferPanel product={transferProduct} actor={actor} onTransferComplete={handleTransferComplete} />
              )}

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
                      <option value="stock_reset">Stock reset</option>
                    </select>
                    <input type="search" placeholder="Search notes" value={movementSearch} onChange={(event) => setMovementSearch(event.target.value)} />
                  </div>
                  {movementError || movementLoading || filteredMovements.length === 0 ? (
                    <RequestState
                      loading={movementLoading}
                      error={movementError}
                      isEmpty={filteredMovements.length === 0}
                      resource="stock history"
                      loadingMessage="Loading stock history..."
                      emptyMessage={movements.length === 0 ? "No stock records yet. Stock appears here after a transfer or when you add stock." : "No stock movements match these filters."}
                      onRetry={() => selectedProduct && loadMovements(selectedProduct)}
                    />
                  ) : (
                    <div className="inventory-movement-list">
                      {filteredMovements.map((movement) => (
                        <div className="inventory-movement" key={movement.id}>
                          <strong>{movement.change > 0 ? '+' : ''}{movement.change}</strong>
                          <div>
                            <strong>{movement.type}</strong>
                            <span>{movement.note || 'No note'}</span>
                            {superAdmin && movement.shopId && (
                              <span>{getShopDisplayName(movement.shopId, movement.shopName, existingShopIds)}</span>
                            )}
                          </div>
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

      {stockConfirmation && (
        <StockConfirmDialog
          summary={stockConfirmation}
          onCancel={() => {
            setStockConfirmation(null);
            stockOperationRef.current = null;
          }}
          onRetry={() => {
            setStockConfirmation(null);
            stockOperationRef.current = null;
            setLoadAttempt((attempt) => attempt + 1);
            if (selectedProduct) loadMovements(selectedProduct);
          }}
          onConfirm={performStockAdjustment}
          onDone={() => {
            setStockConfirmation(null);
            stockOperationRef.current = null;
            closeStockModal();
          }}
        />
      )}

      {printDialogOpen && (
        <ProductPrintDialog
          actor={{ ...printActor, permissions }}
          shops={printShops}
          shopsLoading={false}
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
