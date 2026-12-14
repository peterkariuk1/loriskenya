import { PRODUCT_FORM_CATEGORIES } from "../data/productCategories.js";
import { isSuperAdmin, productPermissions } from "./adminAccess.js";

const categoryOrder = new Map(
  PRODUCT_FORM_CATEGORIES.map((category, index) => [category.trim().toLowerCase(), index])
);
const nameCollator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

const profileOf = (actor) => actor?.profile || actor?.user || actor;
const asText = (value) => (typeof value === "string" ? value.trim() : "");
const asQuantity = (value) => {
  const quantity = Number(value);
  return Number.isFinite(quantity) ? quantity : 0;
};

const compareText = (left, right) => nameCollator.compare(left, right);

const productName = (product) => asText(product?.name) || "Unnamed product";
const productCategory = (product) => {
  const category = asText(product?.category);
  if (!category) return "Uncategorized";
  return PRODUCT_FORM_CATEGORIES.find(
    (known) => known.toLowerCase() === category.toLowerCase()
  ) || category;
};

const genderKey = (product) => {
  const gender = asText(product?.gender).toLowerCase();
  return ["men", "women", "unisex"].includes(gender) ? gender : "other";
};

const genderLabel = {
  men: "Men's products",
  women: "Women's products",
  unisex: "Unisex products",
  other: "Other",
};

const sortProducts = (products) => [...products].sort((left, right) => (
  compareText(productName(left), productName(right))
  || compareText(String(left?.id || ""), String(right?.id || ""))
));

const sortCategories = (categories) => [...categories].sort((left, right) => {
  const leftKey = left.toLowerCase();
  const rightKey = right.toLowerCase();
  const leftIndex = categoryOrder.has(leftKey) ? categoryOrder.get(leftKey) : Number.MAX_SAFE_INTEGER;
  const rightIndex = categoryOrder.has(rightKey) ? categoryOrder.get(rightKey) : Number.MAX_SAFE_INTEGER;
  return leftIndex - rightIndex || compareText(left, right);
});

const resolveOptions = (options, actor) => {
  const profile = profileOf(actor);
  const superAdmin = isSuperAdmin(profile);
  const permissions = productPermissions(profile, actor?.shop);
  const canPrintStock = superAdmin || permissions.editStock;
  const scopeShopId = superAdmin
    ? (options.shopId || "all")
    : (permissions.editStock ? actor?.shop?.id || null : null);
  const includeStock = canPrintStock
    && (options.includeStock === undefined ? canPrintStock : options.includeStock === true);
  const requestedShopColumn = canPrintStock
    && (options.includeShop === undefined ? canPrintStock : options.includeShop === true);

  return {
    superAdmin,
    canPrint: superAdmin || permissions.editProduct || permissions.editStock,
    canPrintStock,
    scopeShopId,
    includePrice: options.includePrice !== false,
    includeStock,
    includeShop: canPrintStock
      && (requestedShopColumn
        || (!superAdmin && includeStock)
        || (superAdmin && scopeShopId === "all" && includeStock)),
    groupByGender: options.groupByGender === true,
    groupByCategory: options.groupByCategory === true,
    startGroupsOnNewPage: options.startGroupsOnNewPage === true,
    hideZeroStock: includeStock && options.hideZeroStock === true,
  };
};

const stockKey = (shopId, productId) => `${shopId}\u0000${productId}`;

const buildRows = ({ products, stockRows, shops, resolved }) => {
  const createRow = (product, quantity, shop) => {
    const row = {
      productId: String(product.id || ""),
      productName: productName(product),
      category: productCategory(product),
      gender: asText(product.gender) || "Other",
      price: Number.isFinite(Number(product.price)) ? Number(product.price) : 0,
    };
    if (resolved.includeStock) row.stockQuantity = quantity;
    if (resolved.includeShop) row.shopName = asText(shop?.name) || "Unknown shop";
    return row;
  };

  if (!resolved.canPrintStock || (!resolved.includeStock && !resolved.includeShop)) {
    const rows = sortProducts(products).map((product) => createRow(product));
    return { rows, afterStockRowJoin: rows.length };
  }

  const productsById = new Map(products.map((product) => [String(product.id), product]));
  const shopsById = new Map(shops.map((shop) => [String(shop.id), shop]));
  const stockByKey = new Map();

  stockRows.forEach((stock) => {
    if (stock?.shopId && stock?.productId) {
      stockByKey.set(stockKey(String(stock.shopId), String(stock.productId)), stock);
    }
  });

  if (resolved.superAdmin && resolved.scopeShopId === "all") {
    const joinedRows = [];
    stockRows.forEach((stock) => {
      const product = productsById.get(String(stock.productId));
      const shop = shopsById.get(String(stock.shopId));
      if (!product || !shop) return;
      const quantity = asQuantity(stock.quantity);
      joinedRows.push({ row: createRow(product, quantity, shop), quantity });
    });
    const rows = joinedRows
      .filter(({ quantity }) => !resolved.hideZeroStock || quantity > 0)
      .map(({ row }) => row)
      .sort((left, right) => (
        compareText(left.productName, right.productName)
        || compareText(left.shopName || "", right.shopName || "")
        || compareText(left.productId, right.productId)
      ));
    return { rows, afterStockRowJoin: joinedRows.length };
  }

  const shop = shopsById.get(String(resolved.scopeShopId)) || resolved.shop || null;

  const joinedRows = sortProducts(products)
    .map((product) => {
      const stock = stockByKey.get(stockKey(String(resolved.scopeShopId), String(product.id)));
      const quantity = asQuantity(stock?.quantity);
      return { product, quantity, shop };
    });
  const rows = joinedRows
    .filter(({ quantity }) => !resolved.hideZeroStock || quantity > 0)
    .map(({ product, quantity, shop: rowShop }) => createRow(product, quantity, rowShop));
  return { rows, afterStockRowJoin: joinedRows.length };
};

const summarizeOptions = (resolved) => {
  const columns = ["Product"];
  if (resolved.includePrice) columns.push("Price");
  if (resolved.includeStock) columns.push("Stock");
  if (resolved.includeShop) columns.push("Shop");
  const grouping = resolved.groupByGender && resolved.groupByCategory
    ? "gender, then product type"
    : resolved.groupByGender
      ? "gender"
      : resolved.groupByCategory
        ? "product type"
        : "none";
  return `Grouped by ${grouping}; columns: ${columns.join(", ")}${resolved.hideZeroStock ? "; zero stock hidden" : ""}.`;
};

const sectionStats = (rows, children, includeStock) => {
  const productCount = rows.length + children.reduce((sum, child) => sum + child.productCount, 0);
  const totalUnits = includeStock
    ? rows.reduce((sum, row) => sum + row.stockQuantity, 0)
      + children.reduce((sum, child) => sum + child.totalUnits, 0)
    : null;
  return { productCount, totalUnits };
};

const makeSection = ({ title, level, rows, children = [], pageBreakBefore = false, includeStock }) => ({
  title,
  level,
  rows,
  children,
  pageBreakBefore,
  ...sectionStats(rows, children, includeStock),
});

const groupedSections = (rows, resolved) => {
  if (!resolved.groupByGender && !resolved.groupByCategory) return [];

  const includeStock = resolved.includeStock;
  if (resolved.groupByGender) {
    const keys = ["men", "women", "unisex", "other"];
    return keys.map((key) => {
      const genderRows = rows.filter((row) => genderKey(row) === key);
      if (!genderRows.length) return null;

      let children = [];
      let directRows = genderRows;
      if (resolved.groupByCategory) {
        const categories = [...new Set(genderRows.map((row) => row.category))];
        children = sortCategories(categories).map((category) => {
          const categoryRows = genderRows.filter((row) => row.category === category);
          return makeSection({
            title: category,
            level: 2,
            rows: categoryRows,
            includeStock,
          });
        });
        directRows = [];
      }

      return makeSection({
        title: genderLabel[key],
        level: 1,
        rows: directRows,
        children,
        pageBreakBefore: resolved.startGroupsOnNewPage && key !== keys.find((candidate) => (
          rows.some((row) => genderKey(row) === candidate)
        )),
        includeStock,
      });
    }).filter(Boolean);
  }

  const categories = sortCategories([...new Set(rows.map((row) => row.category))]);
  return categories.map((category, index) => makeSection({
    title: category,
    level: 1,
    rows: rows.filter((row) => row.category === category),
    pageBreakBefore: resolved.startGroupsOnNewPage && index > 0,
    includeStock,
  }));
};

export function buildPrintModel({ products = [], stockRows = [], shops = [], options = {}, actor = {} } = {}) {
  const resolved = resolveOptions(options, actor);
  const inputProducts = Array.isArray(products) ? products : [];
  const permittedProducts = resolved.canPrint ? inputProducts : [];
  const stockQueryNeeded = resolved.canPrintStock && (resolved.includeStock || resolved.includeShop);
  const inputStockRows = stockQueryNeeded && Array.isArray(stockRows) ? stockRows : [];
  const shopList = Array.isArray(shops) ? shops : [];
  const builtRows = buildRows({
    products: permittedProducts,
    stockRows: inputStockRows,
    shops: shopList,
    resolved: { ...resolved, shop: actor?.shop },
  });
  const rows = builtRows.rows;
  const sections = groupedSections(rows, resolved);
  const afterGrouping = sections.length
    ? sections.reduce((total, section) => total + section.productCount, 0)
    : rows.length;
  const productCount = new Set(rows.map((row) => row.productId)).size;
  const totalUnits = resolved.includeStock
    ? rows.reduce((sum, row) => sum + row.stockQuantity, 0)
    : null;
  const selectedShop = shopList.find((shop) => String(shop.id) === String(resolved.scopeShopId))
    || actor?.shop;
  const scopeLabel = resolved.canPrintStock
    ? (resolved.superAdmin && resolved.scopeShopId === "all"
      ? "All shops"
      : asText(selectedShop?.name) || "Assigned shop")
    : "Catalogue";
  const profile = profileOf(actor);
  const printedBy = asText(actor?.displayName)
    || asText(actor?.firebaseUser?.displayName)
    || asText(profile?.displayName)
    || [profile?.firstName, profile?.lastName || profile?.secondName].filter(Boolean).join(" ")
    || asText(profile?.email)
    || "Unknown user";
  const printedAt = actor?.printedAt instanceof Date ? actor.printedAt : new Date();
  const stockList = resolved.includeStock || resolved.includeShop;
  const stockNotice = stockQueryNeeded && inputStockRows.length === 0
    ? `No stock records exist for ${scopeLabel} yet. Run the stock initialization (Shops page) or record stock first.`
    : "";
  let emptyMessage = "";
  if (!rows.length) {
    if (!permittedProducts.length) {
      emptyMessage = resolved.canPrint
        ? "No products are available to print."
        : "Your permissions do not allow printing these products.";
    } else if (resolved.hideZeroStock) {
      emptyMessage = stockNotice
        ? `${stockNotice} ${permittedProducts.length} products found; all hidden by: Hide zero stock. Untick it or add stock records. Deselect stock columns to print the catalogue instead.`
        : `${permittedProducts.length} products found; all hidden by: Hide zero stock. Untick it or add stock records. Deselect stock columns to print the catalogue instead.`;
    } else if (stockNotice) {
      emptyMessage = `${stockNotice} ${permittedProducts.length} products are available, but no stock rows match this scope. Deselect stock columns to print the catalogue instead.`;
    } else {
      emptyMessage = "No products match the selected print options.";
    }
  }

  return {
    title: stockList ? "Stock list" : "Product list",
    scopeLabel,
    printedBy,
    printedAt,
    options: {
      groupByGender: resolved.groupByGender,
      groupByCategory: resolved.groupByCategory,
      startGroupsOnNewPage: resolved.startGroupsOnNewPage,
      includePrice: resolved.includePrice,
      includeStock: resolved.includeStock,
      includeShop: resolved.includeShop,
      hideZeroStock: resolved.hideZeroStock,
    },
    summary: summarizeOptions(resolved),
    columns: [
      { key: "productName", label: "Product", numeric: false },
      ...(resolved.includePrice ? [{ key: "price", label: "Price (KSh)", numeric: true }] : []),
      ...(resolved.includeStock ? [{ key: "stockQuantity", label: "Stock", numeric: true }] : []),
      ...(resolved.includeShop ? [{ key: "shopName", label: "Shop", numeric: false }] : []),
    ],
    rows,
    sections,
    productCount,
    rowCount: rows.length,
    totalUnits,
    stockNotice,
    emptyMessage,
    debug: {
      productsLoaded: inputProducts.length,
      afterPermissionFiltering: permittedProducts.length,
      afterStockRowJoin: builtRows.afterStockRowJoin,
      afterZeroStockFilter: rows.length,
      afterGrouping,
      groupCount: sections.length,
    },
  };
}
