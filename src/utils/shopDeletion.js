const validQuantity = (value) => (
  typeof value === "number"
  && Number.isSafeInteger(value)
  && value >= 0
);

export function createShopDeletionPlan({
  shop,
  option,
  destinationShop = null,
  stockRows = [],
  products = [],
} = {}) {
  if (!shop?.id || !shop?.name) throw new TypeError("A shop with an id and name is required.");
  if (shop.isMain === true) throw new Error("The main shop cannot be deleted. Mark another shop as main first.");
  if (!["remove", "transfer"].includes(option)) throw new TypeError("Choose a stock removal or transfer option.");
  if (option === "transfer" && (
    !destinationShop
    || destinationShop.active !== true
    || destinationShop.id === shop.id
  )) {
    throw new Error("Choose a different active destination shop.");
  }
  if (!Array.isArray(stockRows) || !Array.isArray(products)) {
    throw new TypeError("Stock rows and products must be arrays.");
  }

  const productsById = new Map(products.map((product) => [product.id, product]));
  const stockByProductId = new Map();
  const destinationStockByProductId = new Map();
  stockRows.forEach((row) => {
    const isSource = row.shopId === shop.id;
    const isDestination = option === "transfer" && row.shopId === destinationShop.id;
    if (!isSource && !isDestination) return;
    if (!row.productId || !validQuantity(row.quantity)) {
      throw new Error(`Stock record ${row.id || "unknown"} has an invalid product or quantity.`);
    }
    const targetRows = isSource ? stockByProductId : destinationStockByProductId;
    if (targetRows.has(row.productId)) {
      throw new Error(`Duplicate stock records exist for product ${row.productId}.`);
    }
    targetRows.set(row.productId, row);
  });

  const changes = [...stockByProductId.values()]
    .filter((row) => row.quantity > 0)
    .map((row) => {
      const product = productsById.get(row.productId);
      if (!product) throw new Error(`Product ${row.productId} is missing; resolve it before deleting this shop.`);
      const destinationRow = destinationStockByProductId.get(row.productId);
      const destinationBefore = destinationRow?.quantity ?? 0;
      if (!validQuantity(destinationBefore)) {
        throw new Error(`Destination stock for ${product.name || row.productId} is invalid.`);
      }
      const productTotalBefore = product.stockQuantity ?? 0;
      if (!validQuantity(productTotalBefore)) {
        throw new Error(`The public stock total for ${product.name || row.productId} is invalid.`);
      }
      if (productTotalBefore < row.quantity) {
        throw new Error(`The public stock total for ${product.name || row.productId} is lower than this shop's stock.`);
      }
      const destinationAfter = option === "transfer"
        ? destinationBefore + row.quantity
        : destinationBefore;
      if (!Number.isSafeInteger(destinationAfter)) {
        throw new Error(`Destination stock for ${product.name || row.productId} exceeds the supported quantity range.`);
      }

      return {
        productId: row.productId,
        productName: product.name || "Unnamed product",
        productImage: product.image || product.imageUrl || product.img || "",
        quantity: row.quantity,
        sourceShopName: shop.name,
        sourceBefore: row.quantity,
        sourceAfter: 0,
        destinationShopName: option === "transfer" ? destinationShop.name : "",
        destinationBefore,
        destinationAfter,
        productTotalBefore,
        productTotalAfter: option === "remove"
          ? productTotalBefore - row.quantity
          : productTotalBefore,
      };
    });
  const totalUnits = changes.reduce((sum, item) => sum + item.quantity, 0);
  if (!Number.isSafeInteger(totalUnits)) {
    throw new Error("The shop stock total exceeds the supported quantity range.");
  }

  return {
    shopId: shop.id,
    shopName: shop.name,
    option,
    destinationShopId: option === "transfer" ? destinationShop.id : null,
    destinationShopName: option === "transfer" ? destinationShop.name : null,
    products: changes,
    totalProducts: changes.length,
    totalUnits,
    assignedAdmins: [],
  };
}

export function getPendingShopClosureItems(items = []) {
  return items.filter((item) => item.status !== "processed");
}

export function isShopClosureResumable(closure) {
  return Boolean(closure && closure.phase !== "complete");
}
