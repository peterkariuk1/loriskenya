import { useEffect } from "react";
import { getSeoTags, serializeJsonLd } from "./seoData.js";

// Per-route <head> management. Updates the tags in place (including the ones the
// prerendered HTML shipped with) so there is never more than one of each.
const applySeo = (meta) => {
  const { title, tags, jsonLd } = getSeoTags(meta);
  if (title) document.title = title;

  tags.forEach(({ selector, tag, attrs }) => {
    const existing = document.head.querySelector(selector);
    if (Object.values(attrs).some((value) => value === undefined || value === null || value === "")) {
      existing?.remove();
      return;
    }
    const element = existing || document.head.appendChild(document.createElement(tag));
    Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
    element.setAttribute("data-seo", "");
  });

  document.head.querySelectorAll('script[type="application/ld+json"][data-seo]').forEach((node) => node.remove());
  jsonLd.forEach((data) => {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.setAttribute("data-seo", "");
    script.textContent = serializeJsonLd(data);
    document.head.appendChild(script);
  });
};

const Seo = (props) => {
  const key = JSON.stringify(props);
  useEffect(() => { applySeo(JSON.parse(key)); }, [key]);
  return null;
};

export default Seo;
