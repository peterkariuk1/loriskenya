// Storefront category pages. Adjust the product mapping here.
// Stored values vary in case and plurality ("Auto Perfumes" vs "auto perfume"),
// so everything is compared through normalizeValue.
export const normalizeValue = (value) => String(value ?? "").trim().toLowerCase().replace(/s$/, "");

const GENDER_ALIASES = { male: "men", man: "men", female: "women", woman: "women" };
const normalizeGender = (value) => {
  const gender = normalizeValue(value);
  return GENDER_ALIASES[gender] || gender;
};

// `seoTitle` / `seoDescription` drive the <title> and meta description (keyword first).
// `legacySlugs` are old paths that redirect to the current slug.
export const STOREFRONT_CATEGORIES = [
  {
    slug: "women-perfumes",
    legacySlugs: ["women"],
    label: "Women",
    title: "Women Loris Perfumes",
    genders: ["women"],
    seoTitle: "Women Perfumes in Kenya | Buy Online | Loris",
    seoDescription: "Shop women perfumes in Kenya at Loris. Browse floral, sweet and fresh scents for her with clear KES prices, M-PESA payment and fast delivery in Nairobi.",
  },
  {
    slug: "men-perfumes",
    legacySlugs: ["men"],
    label: "Men",
    title: "Men Loris Perfumes",
    genders: ["men"],
    seoTitle: "Men Perfumes in Kenya | Buy Online | Loris",
    seoDescription: "Shop men perfumes in Kenya at Loris. Browse fresh, woody and bold scents for him with clear KES prices, M-PESA payment and fast delivery in Nairobi and beyond.",
  },
  {
    slug: "house-fragrances",
    label: "House Fragrances",
    title: "House Fragrances",
    categories: ["auto perfume", "diffusers", "room spray", "candles"],
    seoTitle: "Room Diffusers & House Fragrances in Kenya | Loris",
    seoDescription: "Shop room diffusers in Kenya at Loris: reed diffusers, room sprays and car perfumes for your home and car, with KES prices and fast delivery in Nairobi.",
  },
  {
    slug: "colognes",
    label: "Colognes",
    title: "Colognes",
    categories: ["cologne"],
    seoTitle: "Colognes in Kenya | Buy Online | Loris",
    seoDescription: "Shop colognes in Kenya at Loris. Light, fresh colognes for everyday wear with clear KES prices, M-PESA payment and fast delivery in Nairobi and beyond.",
  },
  {
    slug: "body-care",
    label: "Body Care",
    title: "Body Care",
    categories: ["body care", "lotion", "mist"],
    seoTitle: "Body Care in Kenya | Buy Online | Loris",
    seoDescription: "Shop body care in Kenya at Loris: scented body lotions and body mists to layer with your perfume, with clear KES prices and fast delivery in Nairobi and beyond.",
  },
];

// The "View all products" page. It mixes genders, so it also gets a "For" filter.
export const ALL_PRODUCTS_CATEGORY = {
  slug: "all-products",
  label: "All products",
  title: "All Loris Perfumes",
  all: true,
  genderFilter: true,
  seoTitle: "All Perfumes & Fragrances in Kenya | Buy Online | Loris",
  seoDescription: "Shop all Loris perfumes and fragrances in Kenya: women and men perfumes, room diffusers, colognes and body care with KES prices and fast delivery in Nairobi.",
};

// Where an old `/all-products?category=<value>` link should now go, or null to stay.
// Gender values become their category page; product categories carry the filter along.
export const getCategoryRedirect = (value) => {
  const key = normalizeValue(value);
  if (!key) return null;
  const byGender = STOREFRONT_CATEGORIES.find((item) => item.genders?.includes(normalizeGender(key)));
  if (byGender) return `/${byGender.slug}`;
  const byCategory = STOREFRONT_CATEGORIES.find((item) => item.categories?.some((cat) => normalizeValue(cat) === key));
  return byCategory ? `/${byCategory.slug}?category=${encodeURIComponent(value)}` : null;
};

// The storefront page a product belongs to (breadcrumbs, related products).
// Product-type pages win over gender pages, so a women's body mist sits under Body Care.
export const getProductStorefrontCategory = (product) => (
  STOREFRONT_CATEGORIES.find((item) => item.categories && productMatchesCategory(product, item))
  || STOREFRONT_CATEGORIES.find((item) => item.genders && productMatchesCategory(product, item))
  || ALL_PRODUCTS_CATEGORY
);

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
