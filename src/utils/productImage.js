// Same image rules as the product card.
export const PLACEHOLDER_IMAGE = "https://placehold.co/300x300?text=No+Image";

export const getProductImage = (product) => {
  const imageUrl = product?.image || product?.image_url || product?.img || product?.thumbnail || product?.photo;
  if (imageUrl && typeof imageUrl === "string" && imageUrl.trim() !== "") {
    return imageUrl.startsWith("/") ? `https://pos.loriskenya.com${imageUrl}` : imageUrl;
  }
  return PLACEHOLDER_IMAGE;
};

export const handleImageError = (event) => {
  event.currentTarget.onerror = null;
  event.currentTarget.src = PLACEHOLDER_IMAGE;
};
