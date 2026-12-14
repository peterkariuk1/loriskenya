const isValidStockQuantity = (value) => (
  typeof value === "number"
  && Number.isSafeInteger(value)
  && value >= 0
);

export function getStockTransferValidationError({
  sourceShopId,
  destinationShopId,
  sourceQuantity,
  destinationQuantity,
  quantity,
  note = "",
} = {}) {
  if (!sourceShopId || !destinationShopId) return "Choose an active source and destination shop.";
  if (sourceShopId === destinationShopId) return "Source and destination must be different shops.";
  if (!isValidStockQuantity(sourceQuantity) || !isValidStockQuantity(destinationQuantity)) {
    return "The selected shop has an invalid stock quantity. Correct the stock record before transferring.";
  }
  if (sourceQuantity <= 0) return "The source shop has no stock of this product to transfer.";
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    return "Enter a positive whole-number quantity.";
  }
  if (quantity > sourceQuantity) return "The transfer quantity cannot exceed source stock.";
  if (typeof note !== "string" || note.trim().length > 500) {
    return "The note must be 500 characters or fewer.";
  }
  if (!Number.isSafeInteger(destinationQuantity + quantity)) {
    return "The destination quantity exceeds the supported whole-number range.";
  }
  return "";
}
