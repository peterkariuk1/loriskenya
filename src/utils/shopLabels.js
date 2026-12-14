export function getShopDisplayName(shopId, shopName, existingShopIds) {
  const name = shopName || "Unknown shop";
  if (!shopId || existingShopIds?.has(shopId)) return name;
  return `(deleted shop) ${name}`;
}
