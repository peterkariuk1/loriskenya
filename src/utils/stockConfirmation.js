const formatUnits = (quantity) => `${quantity} ${quantity === 1 ? "unit" : "units"}`;

const normalizeChange = (change) => {
  const before = Number(change.before);
  const after = Number(change.after);
  if (
    !Number.isSafeInteger(before)
    || before < 0
    || !Number.isSafeInteger(after)
    || after < 0
  ) {
    throw new Error("Stock confirmation quantities must be non-negative whole numbers.");
  }
  return {
    productId: change.productId || "",
    productName: change.productName || "Unnamed product",
    productImage: change.productImage || "",
    shopName: change.shopName || "Unknown shop",
    before,
    after,
    change: after - before,
  };
};

export function buildStockChangeSummary({
  type,
  product,
  shop,
  sourceShop,
  destinationShop,
  quantity,
  before,
  after,
  changes = [],
  note = "",
  actorName = "Unknown user",
  title,
  requiresAcknowledgement,
  acknowledgementLabel,
} = {}) {
  let action = title || "";
  let affectedChanges = changes;

  if (type === "add" || type === "remove") {
    const amount = Number(quantity);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error("Stock confirmation quantity must be a positive whole number.");
    }
    const current = Number(before);
    affectedChanges = [{
      productId: product?.id,
      productName: product?.name,
      productImage: product?.image || product?.imageUrl || product?.img,
      shopName: shop?.name,
      before: current,
      after: type === "add" ? current + amount : current - amount,
    }];
    action = `${type === "add" ? "Add" : "Remove"} ${formatUnits(amount)}`;
  } else if (type === "set") {
    const target = Number(quantity);
    if (!Number.isSafeInteger(target) || target < 0) {
      throw new Error("The new stock quantity must be a non-negative whole number.");
    }
    affectedChanges = [{
      productId: product?.id,
      productName: product?.name,
      productImage: product?.image || product?.imageUrl || product?.img,
      shopName: shop?.name,
      before: Number(before),
      after: target,
    }];
    action = `Set quantity to ${formatUnits(target)}`;
  } else if (type === "transfer") {
    const amount = Number(quantity);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error("Stock confirmation quantity must be a positive whole number.");
    }
    const sourceBefore = Number(before);
    const destinationBefore = Number(after);
    affectedChanges = [
      {
        productId: product?.id,
        productName: product?.name,
        productImage: product?.image || product?.imageUrl || product?.img,
        shopName: sourceShop?.name,
        before: sourceBefore,
        after: sourceBefore - amount,
      },
      {
        productId: product?.id,
        productName: product?.name,
        productImage: product?.image || product?.imageUrl || product?.img,
        shopName: destinationShop?.name,
        before: destinationBefore,
        after: destinationBefore + amount,
      },
    ];
    action = `Transfer ${formatUnits(amount)} from ${sourceShop?.name || "source shop"} to ${destinationShop?.name || "destination shop"}`;
  } else {
    action ||= "Update stock";
  }

  const normalizedChanges = affectedChanges.map(normalizeChange);
  if (!normalizedChanges.length && type !== "shop_deletion") {
    throw new Error("A stock confirmation needs at least one affected product.");
  }
  const reduction = normalizedChanges.some((change) => change.change < 0);
  const largeChanges = type === "sale" ? [] : normalizedChanges.filter((change) => (
    Math.abs(change.change) > 100 || (change.before > 0 && change.after === 0)
  ));

  return {
    action,
    changes: normalizedChanges,
    note: String(note || "").trim(),
    actorName: actorName || "Unknown user",
    isReduction: reduction,
    requiresAcknowledgement: requiresAcknowledgement ?? largeChanges.length > 0,
    largeChangeCount: largeChanges.length,
    acknowledgementLabel: acknowledgementLabel || "I have checked these numbers.",
  };
}
