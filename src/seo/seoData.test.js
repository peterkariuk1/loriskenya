import assert from "node:assert/strict";
import test from "node:test";
import {
  getProductAlt,
  getProductBreadcrumbs,
  getProductIdFromParam,
  getProductSeo,
  getProductSize,
  getRelatedProducts,
  productJsonLd,
  productPath,
  renderSeoHead,
  slugify,
} from "./seoData.js";
import { getCategoryRedirect, STOREFRONT_CATEGORIES } from "../utils/storefrontCategories.js";

const ID = "0EvNlf1wowfb8NgFn3oW";
const perfume = {
  id: ID, name: "Loris Frequence N081(Eros Versace)", category: "Frequence", gender: "men",
  price: 1500, quantities: ["50ml"], inStock: true, stockQuantity: 3,
  description: "A fresh, woody scent.", image: "https://f003.backblazeb2.com/file/x.jpeg",
};

test("product URLs are clean and round-trip to the id", () => {
  assert.equal(slugify("Melon & Violet Reed Diffuser "), "melon-and-violet-reed-diffuser");
  assert.equal(productPath(perfume), `/product/loris-frequence-n081-eros-versace-${ID}`);
  assert.equal(getProductIdFromParam(`loris-frequence-n081-eros-versace-${ID}`), ID);
  assert.equal(getProductIdFromParam(ID), ID);
});

test("sizes are joined, including split labels", () => {
  assert.equal(getProductSize({ quantities: ["120", "ml"] }), "120ml");
  assert.equal(getProductSize({ quantities: ["50ml", "100ml"] }), "50ml / 100ml");
  assert.equal(getProductSize({}), "");
});

test("title, description and alt follow the templates", () => {
  const seo = getProductSeo(perfume, 1500);
  assert.equal(seo.title, "Loris Frequence N081(Eros Versace) 50ml | KES 1,500 | Loris Kenya");
  assert.ok(seo.description.startsWith("Loris Frequence N081(Eros Versace) 50ml price in Kenya: KES 1,500."));
  assert.ok(seo.description.length <= 160);
  assert.equal(getProductAlt(perfume), "Loris Frequence N081(Eros Versace) 50ml perfume | Loris Kenya");
  assert.equal(
    getProductAlt({ name: "Coffee reed diffuser", category: "Diffusers", quantities: ["120ml"] }),
    "Coffee Reed Diffuser 120ml | Loris Kenya",
  );
});

test("Product JSON-LD uses KES and stock status", () => {
  const data = productJsonLd(perfume, 1500);
  assert.equal(data["@type"], "Product");
  assert.equal(data.offers.priceCurrency, "KES");
  assert.equal(data.offers.price, "1500");
  assert.equal(data.offers.availability, "https://schema.org/InStock");
  assert.equal(data.brand.name, "Loris");
  const sold = productJsonLd({ ...perfume, stockQuantity: 0 }, 1500);
  assert.equal(sold.offers.availability, "https://schema.org/OutOfStock");
});

test("breadcrumbs place products under their storefront page", () => {
  assert.deepEqual(getProductBreadcrumbs(perfume).map((item) => item.path), ["/", "/men-perfumes", productPath(perfume)]);
  const diffuser = { ...perfume, category: "Diffusers", gender: "women" };
  assert.equal(getProductBreadcrumbs(diffuser)[1].path, "/house-fragrances");
});

test("related products: same category first, in stock only, never itself", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    ...perfume, id: `p${String(i).padStart(2, "0")}`, category: i < 3 ? "Frequence" : "Lotion", gender: i % 2 ? "men" : "women",
  }));
  items.push({ ...perfume, id: "zz-out", stockQuantity: 0 });
  const related = getRelatedProducts(perfume, [perfume, ...items]);
  assert.ok(related.length <= 8);
  assert.ok(!related.some((item) => item.id === ID || item.id === "zz-out"));
  assert.deepEqual(related.slice(0, 3).map((item) => item.category), ["Frequence", "Frequence", "Frequence"]);
});

test("old category links map to the new pages", () => {
  assert.equal(getCategoryRedirect("Men"), "/men-perfumes");
  assert.equal(getCategoryRedirect("Women"), "/women-perfumes");
  assert.equal(getCategoryRedirect("Diffusers"), "/house-fragrances?category=Diffusers");
  assert.equal(getCategoryRedirect("Loris Perfumes"), null);
});

test("category meta descriptions are 150 to 160 characters", () => {
  STOREFRONT_CATEGORIES.forEach(({ slug, seoDescription }) => {
    assert.ok(seoDescription.length >= 150 && seoDescription.length <= 160, slug);
  });
});

test("rendered head escapes values and JSON-LD", () => {
  const html = renderSeoHead({ title: 'A "B" <C>', description: "d", path: "/x", jsonLd: [{ name: "</script>" }] });
  assert.ok(html.includes("<title data-seo>A &quot;B&quot; &lt;C&gt;</title>"));
  assert.ok(html.includes('href="https://loriskenya.co.ke/x"'));
  assert.ok(!html.includes("</script></script>"));
});
