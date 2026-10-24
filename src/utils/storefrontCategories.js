// Storefront category pages. Adjust the product mapping here.
// Stored values vary in case and plurality ("Auto Perfumes" vs "auto perfume"),
// so everything is compared through normalizeValue.
export const normalizeValue = (value) => String(value ?? "").trim().toLowerCase().replace(/s$/, "");

const GENDER_ALIASES = { male: "men", man: "men", female: "women", woman: "women" };
const normalizeGender = (value) => {
  const gender = normalizeValue(value);
  return GENDER_ALIASES[gender] || gender;
};

export const STOREFRONT_CATEGORIES = [
  { slug: "women", label: "Women", title: "Women Loris Perfumes", genders: ["women"] },
  { slug: "men", label: "Men", title: "Men Loris Perfumes", genders: ["men"] },
  {
    slug: "house-fragrances",
    label: "House Fragrances",
    title: "House Fragrances",
    categories: ["auto perfume", "diffusers", "room spray", "candles"],
  },
  { slug: "colognes", label: "Colognes", title: "Colognes", categories: ["cologne"] },
  { slug: "body-care", label: "Body Care", title: "Body Care", categories: ["body care", "lotion", "mist"] },
];

export const getStorefrontCategory = (slug) => STOREFRONT_CATEGORIES.find((item) => item.slug === slug) || null;

export const isStorefrontPath = (pathname) => (
  pathname === "/" || pathname === "/all-products" || STOREFRONT_CATEGORIES.some(({ slug }) => pathname === `/${slug}`)
);

export const productMatchesCategory = (product, config) => {
  if (!product || !config) return false;
  if (config.genders) return config.genders.includes(normalizeGender(product.gender));
  const category = normalizeValue(product.category);
  return config.categories.some((item) => normalizeValue(item) === category);
};

export const getPriceBounds = (products) => {
  const prices = products.map((product) => Number(product.price) || 0);
  if (!prices.length) return { min: 0, max: 0 };
  return { min: Math.min(...prices), max: Math.max(...prices) };
};

export const clampPriceRange = (range, bounds) => {
  const min = Math.min(Math.max(Number(range?.min ?? bounds.min), bounds.min), bounds.max);
  const max = Math.max(Math.min(Number(range?.max ?? bounds.max), bounds.max), min);
  return { min, max };
};

const inPriceRange = (product, range) => {
  const price = Number(product.price) || 0;
  return price >= range.min && price <= range.max;
};

// One option per distinct category on the page, counted after the price filter.
export const getCategoryOptions = (products, range) => {
  const options = new Map();
  products.forEach((product) => {
    const key = normalizeValue(product.category);
    if (!key) return;
    const option = options.get(key) || { key, label: String(product.category).trim(), count: 0 };
    if (inPriceRange(product, range)) option.count += 1;
    options.set(key, option);
  });
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label));
};

export const filterProducts = (products, { range, categories = [] }) => {
  const selected = new Set(categories);
  return products.filter((product) => (
    inPriceRange(product, range) && (!selected.size || selected.has(normalizeValue(product.category)))
  ));
};
