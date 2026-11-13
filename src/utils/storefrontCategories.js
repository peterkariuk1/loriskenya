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

// The "View all products" page. It mixes genders, so it also gets a "For" filter.
export const ALL_PRODUCTS_CATEGORY = {
  slug: "all-products",
  label: "All products",
  title: "All Loris Perfumes",
  all: true,
  genderFilter: true,
};

export const getStorefrontCategory = (slug) => (
  [...STOREFRONT_CATEGORIES, ALL_PRODUCTS_CATEGORY].find((item) => item.slug === slug) || null
);

export const isStorefrontPath = (pathname) => (
  pathname === "/" || pathname === "/all-products" || pathname === "/offers" || pathname.startsWith("/offers/")
  || STOREFRONT_CATEGORIES.some(({ slug }) => pathname === `/${slug}`)
);

export const productMatchesCategory = (product, config) => {
  if (!product || !config) return false;
  if (config.all) return true;
  if (config.match) return config.match(product);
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

const matchesSelection = (selected, value) => !selected.length || selected.includes(value);

// One option per distinct category on the page, counted after the price (and "For") filters.
export const getCategoryOptions = (products, range, genders = []) => {
  const options = new Map();
  products.forEach((product) => {
    const key = normalizeValue(product.category);
    if (!key) return;
    const option = options.get(key) || { key, label: String(product.category).trim(), count: 0 };
    if (inPriceRange(product, range) && matchesSelection(genders, normalizeGender(product.gender))) option.count += 1;
    options.set(key, option);
  });
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label));
};

export const GENDER_OPTIONS = [
  { key: "men", label: "Men" },
  { key: "women", label: "Women" },
  { key: "unisex", label: "Unisex" },
];

// "For" options, counted after the price and category filters.
export const getGenderOptions = (products, range, categories = []) => GENDER_OPTIONS.map((option) => ({
  ...option,
  count: products.filter((product) => (
    normalizeGender(product.gender) === option.key
    && inPriceRange(product, range)
    && matchesSelection(categories, normalizeValue(product.category))
  )).length,
}));

export const filterProducts = (products, { range, categories = [], genders = [] }) => products.filter((product) => (
  inPriceRange(product, range)
  && matchesSelection(categories, normalizeValue(product.category))
  && matchesSelection(genders, normalizeGender(product.gender))
));
