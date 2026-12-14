const formatNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString("en-KE", { maximumFractionDigits: 2 })
    : "0";
};

const formatPrice = (value) => {
  const price = Number(value);
  return `KSh ${Number.isFinite(price) ? price.toLocaleString() : "0"}`;
};
const countLabel = (value, singular, plural = `${singular}s`) => (
  `${formatNumber(value)} ${Number(value) === 1 ? singular : plural}`
);

const formatDateTime = (value) => new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
}).format(value instanceof Date ? value : new Date(value));

export const escapePrintHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const renderCell = (row, column) => {
  const value = row[column.key];
  if (column.key === "productName") {
    const gender = String(row.gender || "Other");
    const displayGender = gender.charAt(0).toUpperCase() + gender.slice(1);
    return `<td><strong>${escapePrintHtml(row.productName)}</strong><small class="print-product-meta">${escapePrintHtml(row.category)} · ${escapePrintHtml(displayGender)}</small></td>`;
  }
  const formatted = column.key === "price"
    ? formatPrice(value)
    : column.key === "stockQuantity"
      ? formatNumber(value)
      : escapePrintHtml(value);
  return `<td${column.numeric ? ' class="print-number"' : ""}>${formatted}</td>`;
};

const renderTable = (rows, model, includeSubtotal = false, subtotal = null) => {
  const headers = model.columns
    .map((column) => `<th${column.numeric ? ' class="print-number"' : ""}>${escapePrintHtml(column.label)}</th>`)
    .join("");
  const bodyRows = rows.map((row) => (
    `<tr>${model.columns.map((column) => renderCell(row, column)).join("")}</tr>`
  )).join("");
  const subtotalRow = includeSubtotal && model.options.includeStock
    ? `<tr class="print-subtotal"><th colspan="${model.columns.length}">Subtotal · ${countLabel(subtotal?.productCount || 0, "row")}</th><td class="print-number">${countLabel(subtotal?.totalUnits || 0, "unit")}</td></tr>`
    : "";
  const finalSubtotalRow = subtotalRow
    ? subtotalRow.replace(`colspan="${model.columns.length}"`, `colspan="${Math.max(1, model.columns.length - 1)}"`)
    : "";

  return `<table class="print-table"><thead><tr>${headers}</tr></thead><tbody>${bodyRows}${finalSubtotalRow}</tbody></table>`;
};

const renderSection = (section, model) => {
  const headingTag = section.level === 1 ? "h2" : "h3";
  const pageBreak = section.pageBreakBefore ? " print-page-break" : "";
  const heading = `<${headingTag} class="print-group-heading print-group-level-${section.level}${pageBreak}"><span>${escapePrintHtml(section.title)}</span><small>${countLabel(section.productCount, "product")}${model.options.includeStock ? ` · ${countLabel(section.totalUnits, "unit")}` : ""}</small></${headingTag}>`;
  const content = section.children.length
    ? section.children.map((child) => renderSection(child, model)).join("")
    : renderTable(section.rows, model, true, section);
  const parentSubtotal = section.children.length && model.options.includeStock
    ? `<p class="print-parent-subtotal">Subtotal · ${countLabel(section.productCount, "product")} · ${countLabel(section.totalUnits, "unit")}</p>`
    : "";
  return `<section class="print-group print-group-level-${section.level}">${heading}${content}${parentSubtotal}</section>`;
};

const pageNumberStyles = `
  @page {
    size: A4 portrait;
    margin: 16mm 13mm 20mm;
    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font: 9pt Arial, sans-serif;
    }
  }
`;

const printStyles = `
  ${pageNumberStyles}
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; color: #000; background: #fff; font: 10pt Arial, Helvetica, sans-serif; }
  body { padding-bottom: 12mm; }
  .print-document { width: 100%; }
  .print-header { border-bottom: 2px solid #000; margin-bottom: 8mm; padding-bottom: 4mm; }
  .print-header h1 { margin: 0 0 2mm; font-size: 19pt; }
  .print-header p { margin: 1mm 0; }
  .print-summary { margin-top: 3mm !important; font-weight: 600; }
  .print-options-summary { font-size: 9pt; }
  .print-stock-notice { margin-top: 2mm !important; padding: 2mm; border: 1px solid #000; font-size: 9pt; }
  .print-group { margin: 0 0 6mm; }
  .print-group-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8mm; margin: 5mm 0 2mm; padding: 2mm 0; border-bottom: 1.5px solid #000; break-after: avoid-page; page-break-after: avoid; }
  .print-group-heading span { font-size: 13pt; font-weight: 700; }
  .print-group-level-2 .print-group-heading { margin-top: 3mm; border-bottom-width: 1px; }
  .print-group-level-2 .print-group-heading span { font-size: 11pt; }
  .print-group-heading small { font-size: 8.5pt; white-space: nowrap; }
  .print-page-break { break-before: page; page-break-before: always; }
  .print-table { width: 100%; border-collapse: collapse; margin: 0 0 2mm; }
  .print-table thead { display: table-header-group; }
  .print-table th, .print-table td { padding: 2.2mm 2mm; border-bottom: 1px solid #777; text-align: left; vertical-align: top; }
  .print-table thead th { border-top: 1px solid #000; border-bottom: 2px solid #000; font-weight: 700; }
  .print-table .print-number { text-align: right; white-space: nowrap; }
  .print-product-meta { display: block; margin-top: 1mm; color: #333; font-size: 8.5pt; }
  .print-table tbody tr { break-inside: avoid; page-break-inside: avoid; }
  .print-subtotal th, .print-subtotal td { border-top: 1.5px solid #000; border-bottom: 2px solid #000; font-weight: 700; }
  .print-parent-subtotal { margin: 1mm 0 4mm; padding: 2mm; border-top: 1.5px solid #000; border-bottom: 2px solid #000; text-align: right; font-weight: 700; break-inside: avoid; }
  .print-grand-total { margin-top: 5mm; padding: 3mm 0; border-top: 2px solid #000; border-bottom: 2px solid #000; text-align: right; font-size: 12pt; font-weight: 700; break-inside: avoid; }
  .print-empty { padding: 8mm 0; font-weight: 700; }
  .print-footer { position: fixed; right: 0; bottom: -14mm; left: 0; padding-top: 2mm; border-top: 1px solid #555; font-size: 8pt; text-align: left; }
  h1, h2, h3 { break-after: avoid-page; page-break-after: avoid; }
  @media print {
    html, body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    a { color: #000; text-decoration: none; }
  }
`;

const renderGrandTotal = (model) => (
  model.options.includeStock
    ? `<p class="print-grand-total">Grand total · ${countLabel(model.totalUnits, "unit")}</p>`
    : ""
);

export function renderProductPrintHtml(model) {
  const rowSummary = model.productCount === model.rowCount
    ? `${countLabel(model.productCount, "product")} will be printed.`
    : `${countLabel(model.productCount, "product")} across ${countLabel(model.rowCount, "product/shop row")} will be printed.`;
  const body = model.rowCount === 0
    ? `<p class="print-empty">${escapePrintHtml(model.emptyMessage || "No products match")}</p>`
    : model.sections.length
      ? model.sections.map((section) => renderSection(section, model)).join("")
      : renderTable(
        model.rows,
        model,
        model.options.includeStock,
        { productCount: model.rowCount, totalUnits: model.totalUnits }
      );
  const footer = `<footer class="print-footer">${escapePrintHtml(model.scopeLabel)}</footer>`;
  const stockNotice = model.stockNotice && !model.emptyMessage?.includes(model.stockNotice)
    ? `<p class="print-stock-notice">${escapePrintHtml(model.stockNotice)}</p>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapePrintHtml(model.title)}</title>
    <style>${printStyles}</style>
  </head>
  <body>
    <main class="print-document">
      <header class="print-header">
        <h1>${escapePrintHtml(model.title)}</h1>
        <p><strong>Shop:</strong> ${escapePrintHtml(model.scopeLabel)}</p>
        <p><strong>Printed by:</strong> ${escapePrintHtml(model.printedBy)} · ${escapePrintHtml(formatDateTime(model.printedAt))}</p>
        <p class="print-options-summary">${escapePrintHtml(model.summary)}</p>
        ${stockNotice}
        <p class="print-summary">${escapePrintHtml(rowSummary)}</p>
      </header>
      ${body}
      ${renderGrandTotal(model)}
    </main>
    ${footer}
  </body>
</html>`;
}

const toNairobiDate = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const slug = (value) => String(value || "")
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-zA-Z0-9]+/g, "-")
  .replace(/^-|-$/g, "")
  .toLowerCase() || "shop";

export function getProductPrintFilename(model) {
  const prefix = model.options.includeStock || model.options.includeShop ? "Stock" : "Products";
  return `${prefix}-${slug(model.scopeLabel)}-${toNairobiDate(model.printedAt)}`;
}
