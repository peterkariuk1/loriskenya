// Build-time prerendering for crawlers. Runs after `vite build` (see package.json).
//
// Reads products and offers from Firestore and writes real HTML for the home page,
// the category pages and every product page, with the right <title>, meta description,
// canonical, JSON-LD and visible content (H1, breadcrumb, description, links). The React
// app then mounts over it as usual. Also writes sitemap.xml and the plain SPA shell that
// vercel.json falls back to for every other route.
//
// Products added after a deploy still work (the SPA renders them); they get prerendered
// HTML and a sitemap entry on the next build.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { initializeApp } from "firebase/app";
import { collection, getDocs, getFirestore, limit, orderBy, query, Timestamp, where } from "firebase/firestore";
import { firebaseOptions } from "../firebase/firebaseOptions.js";
import { ALL_PRODUCTS_CATEGORY, productMatchesCategory, STOREFRONT_CATEGORIES } from "../src/utils/storefrontCategories.js";
import { isProductAvailable } from "../src/utils/inventory.js";
import { getDisplayPrice } from "../src/offers/pricing.js";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  cleanText,
  escapeHtml,
  formatKes,
  getCategoryBreadcrumbs,
  getProductAlt,
  getProductBreadcrumbs,
  getProductImageUrl,
  getProductSeo,
  getRelatedProducts,
  HOME_SEO,
  organizationJsonLd,
  productJsonLd,
  productPath,
  renderSeoHead,
  titleCase,
} from "../src/seo/seoData.js";

// Same list as STOREFRONT_OFFER_TYPES in src/data/offerStore.js (that module needs the browser).
const STOREFRONT_OFFER_TYPES = ["price_cut", "bundle", "buy_get_free"];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const CATEGORY_PAGES = [...STOREFRONT_CATEGORIES, ALL_PRODUCTS_CATEGORY];

const SEO_REGION = /<!-- seo:start[\s\S]*?<!-- seo:end -->/;
const APP_SLOT = "<!--app-html-->";

// Minimal, readable layout for the moment before the app's JavaScript takes over.
const PRERENDER_STYLE = `<style>.seo-prerender{max-width:1200px;margin:0 auto;padding:16px 20px;font-family:system-ui,sans-serif;line-height:1.5}.seo-prerender img{max-width:320px;width:100%;height:auto}.seo-prerender ol,.seo-prerender ul{padding-left:20px}</style>`;

const fetchCatalog = async () => {
  const db = getFirestore(initializeApp(firebaseOptions));
  const [productSnap, offers] = await Promise.all([
    getDocs(query(collection(db, "products"), orderBy("createdAt", "desc"), limit(1000))),
    getDocs(query(collection(db, "offers"), where("endAt", ">", Timestamp.now())))
      .then((snap) => snap.docs.map((item) => ({ id: item.id, ...item.data() })))
      .catch((error) => {
        console.warn("[prerender] Offers unavailable, using regular prices:", error?.code || error);
        return [];
      }),
  ]);
  return {
    products: productSnap.docs.map((item) => ({ id: item.id, ...item.data() })),
    offers: offers.filter((offer) => STOREFRONT_OFFER_TYPES.includes(offer.type)),
  };
};

const fillTemplate = (template, head, body) => {
  if (!SEO_REGION.test(template) || !template.includes(APP_SLOT)) {
    throw new Error("dist/index.html is missing the <!-- seo:start --> region or the <!--app-html--> slot");
  }
  return template
    .replace(SEO_REGION, () => `${head}\n    ${PRERENDER_STYLE}`)
    .replace(APP_SLOT, () => body);
};

const writePage = async (routePath, html) => {
  const file = routePath === "/"
    ? path.join(dist, "index.html")
    : path.join(dist, ...routePath.split("/").filter(Boolean), "index.html");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, html);
};

const link = (href, text) => `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;

const breadcrumbHtml = (items) => `<nav aria-label="Breadcrumb"><ol>${items.map((item, index) => (
  index === items.length - 1
    ? `<li aria-current="page">${escapeHtml(item.name)}</li>`
    : `<li>${link(item.path, item.name)}</li>`
)).join("")}</ol></nav>`;

const categoryNavHtml = () => `<nav aria-label="Shop by category"><ul>${CATEGORY_PAGES
  .map((config) => `<li>${link(`/${config.slug}`, config.label)}</li>`).join("")}</ul></nav>`;

const productListHtml = (products, priceOf) => (products.length
  ? `<ul>${products.map((product) => (
    `<li>${link(productPath(product), titleCase(product.name))} - ${escapeHtml(formatKes(priceOf(product)))}${isProductAvailable(product) ? "" : " (out of stock)"}</li>`
  )).join("")}</ul>`
  : "");

const main = async () => {
  const template = await readFile(path.join(dist, "index.html"), "utf8");

  // The fallback for every route without its own HTML (checkout, admin, new products...).
  // It carries no canonical, so it never claims to be another page.
  const shell = template.replace(APP_SLOT, "");
  await writeFile(path.join(dist, "app-shell.html"), shell);
  await writePage("/product", shell); // /product/?pid=... (old share links)

  let products = [];
  let offers = [];
  try {
    ({ products, offers } = await fetchCatalog());
  } catch (error) {
    console.warn("[prerender] Could not read Firestore; pages are written without products:", error?.code || error);
  }
  const priceOf = (product) => getDisplayPrice(product, offers).price;

  // Home
  const bestSellers = products.filter((product) => product.isBestSeller && isProductAvailable(product));
  await writePage("/", fillTemplate(
    template,
    renderSeoHead({ ...HOME_SEO, path: "/", jsonLd: [organizationJsonLd()] }),
    `<main class="seo-prerender"><h1>Browse Categories</h1>${categoryNavHtml()}${bestSellers.length ? `<h2>Best sellers</h2>${productListHtml(bestSellers, priceOf)}` : ""}</main>`,
  ));

  // Category pages: title-card H1, breadcrumb, and a crawlable link to every product.
  for (const config of CATEGORY_PAGES) {
    const breadcrumbs = getCategoryBreadcrumbs(config);
    const items = products.filter((product) => productMatchesCategory(product, config));
    await writePage(`/${config.slug}`, fillTemplate(
      template,
      renderSeoHead({
        title: config.seoTitle,
        description: config.seoDescription,
        path: `/${config.slug}`,
        jsonLd: [breadcrumbJsonLd(breadcrumbs)],
      }),
      `<main class="seo-prerender">${breadcrumbHtml(breadcrumbs)}<h1>${escapeHtml(config.title)}</h1>${productListHtml(items, priceOf)}${categoryNavHtml()}</main>`,
    ));
  }

  // Product pages, plus a redirect at each old /product/<id> address.
  for (const product of products) {
    const price = priceOf(product);
    const canonicalPath = productPath(product);
    const seo = getProductSeo(product, price);
    const breadcrumbs = getProductBreadcrumbs(product);
    const image = getProductImageUrl(product);
    const description = cleanText(product.description);
    const related = getRelatedProducts(product, products);

    await writePage(canonicalPath, fillTemplate(
      template,
      renderSeoHead({
        ...seo,
        path: canonicalPath,
        image,
        type: "product",
        jsonLd: [productJsonLd(product, price), breadcrumbJsonLd(breadcrumbs)],
      }),
      `<main class="seo-prerender">${breadcrumbHtml(breadcrumbs)}`
      + `<h1>${escapeHtml(titleCase(product.name))}</h1>`
      + (image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(getProductAlt(product))}" width="320" height="320" fetchpriority="high">` : "")
      + `<p>${escapeHtml(formatKes(price))} - ${isProductAvailable(product) ? "In stock" : "Out of stock"}</p>`
      + (description ? `<p>${escapeHtml(description)}</p>` : "")
      + (related.length ? `<h2>You may also like</h2>${productListHtml(related, priceOf)}` : "")
      + `</main>`,
    ));

    const target = escapeHtml(canonicalPath);
    await writePage(`/product/${product.id}`, `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(seo.title)}</title>
    <link rel="canonical" href="${escapeHtml(absoluteUrl(canonicalPath))}" />
    <meta http-equiv="refresh" content="0; url=${target}" />
    <script>location.replace(${JSON.stringify(canonicalPath)} + location.search + location.hash);</script>
  </head>
  <body><a href="${target}">${escapeHtml(titleCase(product.name))}</a></body>
</html>
`);
  }

  // sitemap.xml: home, category pages and every in-stock product.
  const urls = [
    "/",
    ...CATEGORY_PAGES.map((config) => `/${config.slug}`),
    ...products.filter(isProductAvailable).map(productPath),
  ];
  await writeFile(path.join(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${escapeHtml(absoluteUrl(url))}</loc></url>`).join("\n")}
</urlset>
`);

  console.log(`[prerender] ${CATEGORY_PAGES.length + 1} listing pages, ${products.length} product pages, ${urls.length} sitemap URLs`);
};

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("[prerender] failed:", error);
    process.exit(1);
  });
