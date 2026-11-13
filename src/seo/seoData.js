// SEO data shared by the browser (<Seo />) and the build-time prerender script.
// Pure: no DOM, no Firestore, so both sides produce identical titles, URLs and JSON-LD.
import {
  ALL_PRODUCTS_CATEGORY,
  getProductStorefrontCategory,
  normalizeValue,
  productMatchesCategory,
} from "../utils/storefrontCategories.js";
import { isProductAvailable } from "../utils/inventory.js";
import { getProductImage, PLACEHOLDER_IMAGE } from "../utils/productImage.js";

export const SITE_URL = "https://loriskenya.co.ke";
export const SITE_NAME = "Loris Kenya";
export const LOGO_PATH = "/lorislogo.png";
export const PHONE = "+254753380900";
export const EMAIL = "info@loriskenya.com";
export const SOCIAL_LINKS = ["https://www.instagram.com/lorisparfumekenya"];

export const HOME_SEO = {
  title: "Perfumes in Kenya | Shop Online with Fast Delivery | Loris",
  description: "Buy perfumes in Kenya from Loris: women and men perfumes, room diffusers, colognes and body care. Clear KES prices, M-PESA payment and fast delivery in Nairobi.",
};

export const NOINDEX = "noindex, nofollow";

export const absoluteUrl = (path = "/") => `${SITE_URL}${path}`;

export const cleanText = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

export const titleCase = (value) => cleanText(value)
  .split(" ")
  .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
  .join(" ");

export const truncate = (value, max = 160) => {
  const text = cleanText(value);
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.6 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,.;:–-]+$/, "")}…`;
};

export const slugify = (value) => String(value ?? "")
  .normalize("NFKD")
  .replace(/[̀-ͯ]/g, "")
  .toLowerCase()
  .replace(/&/g, " and ")
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 80)
  .replace(/-+$/, "");

// One canonical URL per product: /product/<name-slug>-<firestore id>.
export const productPath = (product) => (
  `/product/${[slugify(product?.name), product?.id].filter(Boolean).join("-")}`
);

// "/product/<slug>-<id>" gives the id; old "/product/<id>" links pass straight through.
const FIRESTORE_ID = /^[A-Za-z0-9]{20}$/;
export const getProductIdFromParam = (param) => {
  const value = String(param ?? "").trim();
  const tail = value.slice(value.lastIndexOf("-") + 1);
  return FIRESTORE_ID.test(tail) ? tail : value;
};

export const categoryPath = (config) => `/${config.slug}`;

// "melon-and-violet-reed-diffuser.jpeg" for a newly uploaded product image.
export const getImageFileName = (productName, file) => {
  const fromName = String(file?.name ?? "").match(/\.([a-z0-9]+)$/i)?.[1];
  const fromType = String(file?.type ?? "").split("/")[1];
  const extension = (fromName || fromType || "jpg").toLowerCase().replace("jpeg", "jpg");
  return `${slugify(productName) || "product"}.${extension}`;
};

// Size labels are stored as ["50ml"], ["50ml", "100ml"] or occasionally ["120", "ml"].
export const getProductSize = (product) => {
  const parts = Array.isArray(product?.quantities)
    ? product.quantities
    : String(product?.quantities ?? "").split(/\s+/);
  const sizes = [];
  parts.map((part) => cleanText(part)).filter(Boolean).forEach((part) => {
    if (/^[a-z]+$/i.test(part) && /\d$/.test(sizes[sizes.length - 1] || "")) {
      sizes[sizes.length - 1] += part.toLowerCase();
    } else {
      sizes.push(part);
    }
  });
  return sizes.join(" / ");
};

// "Aura 100ml"; the size is skipped when the name already includes it.
export const getProductNameWithSize = (product) => {
  const name = titleCase(product?.name) || "Product";
  const size = getProductSize(product);
  const squash = (value) => value.toLowerCase().replace(/\s+/g, "");
  return size && !squash(name).includes(squash(size)) ? `${name} ${size}` : name;
};

export const formatKes = (price) => `KES ${Math.round(Number(price) || 0).toLocaleString("en-US")}`;

const PERFUME_CATEGORIES = ["loris perfume", "niche perfume", "frequence", "dmar", "mystery perfume", "perfume"];

// "<Name> <size> perfume | Loris Kenya". Non-perfume items (diffusers, lotions) already
// name what they are, so they are not mislabelled as perfume.
export const getProductAlt = (product) => {
  const name = getProductNameWithSize(product);
  const category = normalizeValue(product?.category);
  let noun = "";
  if (category === "cologne" && !/cologne/i.test(name)) noun = " cologne";
  else if (PERFUME_CATEGORIES.includes(category) && !/perfume|parfum|cologne/i.test(name)) noun = " perfume";
  return `${name}${noun} | Loris Kenya`;
};

// Brand only when known: an explicit field, or Loris' own line.
export const getProductBrand = (product) => {
  if (cleanText(product?.brand)) return cleanText(product.brand);
  if (normalizeValue(product?.category) === "loris perfume") return "Loris";
  return /\bloris\b/i.test(`${product?.name ?? ""} ${product?.description ?? ""}`) ? "Loris" : null;
};

export const getProductImageUrl = (product) => {
  const image = getProductImage(product);
  return image === PLACEHOLDER_IMAGE ? null : image;
};

export const getProductSeo = (product, price) => {
  const nameWithSize = getProductNameWithSize(product);
  const lead = `${nameWithSize} price in Kenya: ${formatKes(price)}${isProductAvailable(product) ? "" : " (currently out of stock)"}.`;
  const description = cleanText(product?.description);
  return {
    title: `${nameWithSize} | ${formatKes(price)} | Loris Kenya`,
    description: truncate(description
      ? `${lead} ${description}`
      : `${lead} Order online from Loris Kenya with fast delivery in Nairobi and beyond.`),
  };
};

export const getProductBreadcrumbs = (product) => {
  const config = getProductStorefrontCategory(product);
  return [
    { name: "Home", path: "/" },
    { name: config.label, path: categoryPath(config) },
    { name: titleCase(product?.name) || "Product", path: productPath(product) },
  ];
};

export const getCategoryBreadcrumbs = (config) => [
  { name: "Home", path: "/" },
  { name: config.label, path: categoryPath(config) },
];

export const breadcrumbJsonLd = (items) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((item, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: item.name,
    item: absoluteUrl(item.path),
  })),
});

// Products have one price for every size, so a single Offer is always correct here.
export const productJsonLd = (product, price) => {
  const url = absoluteUrl(productPath(product));
  const image = getProductImageUrl(product);
  const description = cleanText(product?.description);
  const brand = getProductBrand(product);
  const data = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: getProductNameWithSize(product),
    url,
    sku: product.sku_leave_blank_to_auto_generate_sku || product.id,
    ...(image && { image: [image] }),
    ...(description && { description }),
    ...(brand && { brand: { "@type": "Brand", name: brand } }),
    ...(product?.category && { category: cleanText(product.category) }),
  };
  if (Number(price) > 0) {
    data.offers = {
      "@type": "Offer",
      url,
      priceCurrency: "KES",
      price: String(Math.round(Number(price))),
      availability: isProductAvailable(product) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: SITE_NAME },
    };
  }
  return data;
};

export const organizationJsonLd = () => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE_NAME,
  url: absoluteUrl("/"),
  logo: absoluteUrl(LOGO_PATH),
  telephone: PHONE,
  email: EMAIL,
  address: { "@type": "PostalAddress", addressLocality: "Nairobi", addressCountry: "KE" },
  sameAs: SOCIAL_LINKS,
});

// 6 to 8 in-stock products, closest first: same product category, then the same
// storefront page, then the same gender. Deterministic, so the prerendered HTML and
// the live page link to the same products.
export const getRelatedProducts = (product, products = [], limit = 8) => {
  if (!product) return [];
  const config = getProductStorefrontCategory(product);
  const category = normalizeValue(product.category);
  const gender = normalizeValue(product.gender);
  const score = (item) => (
    (normalizeValue(item.category) === category ? 4 : 0)
    + (config !== ALL_PRODUCTS_CATEGORY && productMatchesCategory(item, config) ? 2 : 0)
    + (normalizeValue(item.gender) === gender ? 1 : 0)
  );
  return products
    .filter((item) => item && item.id !== product.id && isProductAvailable(item))
    .map((item) => ({ item, score: score(item) + (item.isBestSeller ? 0.5 : 0) }))
    .filter(({ score: value }) => value >= 1)
    .sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1))
    .slice(0, limit)
    .map(({ item }) => item);
};

// The managed <head> tags for one page, as plain data. <Seo /> applies them to the DOM,
// the prerender script prints them as HTML; both mark them with data-seo.
export const getSeoTags = ({ title, description, path, robots, image, type = "website", jsonLd = [] }) => {
  const url = path ? absoluteUrl(path) : undefined;
  const meta = (key, value, content) => ({
    selector: `meta[${key}="${value}"]`,
    tag: "meta",
    attrs: { [key]: value, content },
  });
  return {
    title,
    tags: [
      meta("name", "description", description),
      meta("name", "robots", robots),
      { selector: 'link[rel="canonical"]', tag: "link", attrs: { rel: "canonical", href: url } },
      meta("property", "og:site_name", SITE_NAME),
      meta("property", "og:type", type),
      meta("property", "og:title", title),
      meta("property", "og:description", description),
      meta("property", "og:url", url),
      meta("property", "og:image", image || absoluteUrl(LOGO_PATH)),
      meta("name", "twitter:card", "summary_large_image"),
    ],
    jsonLd: jsonLd.filter(Boolean),
  };
};

const escapeHtml = (value) => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

export { escapeHtml };

export const serializeJsonLd = (data) => JSON.stringify(data).replace(/</g, "\\u003c");

export const renderSeoHead = (meta) => {
  const { title, tags, jsonLd } = getSeoTags(meta);
  const lines = [`<title data-seo>${escapeHtml(title)}</title>`];
  tags.forEach(({ tag, attrs }) => {
    if (Object.values(attrs).some((value) => value === undefined || value === null || value === "")) return;
    const attributes = Object.entries(attrs).map(([key, value]) => `${key}="${escapeHtml(value)}"`).join(" ");
    lines.push(`<${tag} ${attributes} data-seo />`);
  });
  jsonLd.forEach((data) => lines.push(`<script type="application/ld+json" data-seo>${serializeJsonLd(data)}</script>`));
  return lines.join("\n    ");
};
