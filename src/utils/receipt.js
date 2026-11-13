export const isWalkInName = (value) => (
  /^(?:walk[-\s]?in|walk[-\s]?in\s+customer)$/i.test(String(value || '').trim())
);

export const getReceiptGreeting = (customerName) => {
  if (isWalkInName(customerName)) return 'Hello,';
  const firstName = String(customerName || '').trim().split(/\s+/)[0];
  return firstName ? `Hello ${firstName},` : 'Hello,';
};

// POS discounts are whole-shilling cash amounts between 0 and the subtotal.
export const parseCashDiscount = (value, subtotal) => {
  const text = String(value ?? '').trim();
  if (!text) return { amount: 0, error: '' };
  if (!/^\d+$/.test(text)) return { amount: 0, error: 'Enter whole shillings (no decimals or minus sign).' };
  const amount = Number(text);
  if (amount > subtotal) return { amount: 0, error: `Discount cannot exceed the subtotal (KSh ${Number(subtotal || 0).toLocaleString()}).` };
  return { amount, error: '' };
};

// Older sales stored discountPercent alongside the amount; prefer the stored amount.
export const getSaleDiscountAmount = (sale) => {
  const amount = Number(sale?.discount);
  if (Number.isFinite(amount) && amount > 0) return amount;
  const percent = Number(sale?.discountPercent);
  const subtotal = Number(sale?.subtotal);
  if (Number.isFinite(percent) && percent > 0 && Number.isFinite(subtotal)) return subtotal * (percent / 100);
  return 0;
};

const formatKsh = (value) => `KSh ${Number(value || 0).toLocaleString()}`;

// "Amber x2, Cedar x1" for older sales; offer sales add the offer name, saving and FREE items.
export const formatReceiptItems = (sale) => (sale?.items || []).map((item) => {
  const base = `${item.name} x${item.quantity}`;
  if (item.isFree) return `${base} FREE${item.offerName ? ` (${item.offerName})` : ''}`;
  if (item.offerName && Number(item.saved) > 0) return `${base} (${item.offerName}, saved ${formatKsh(item.saved)})`;
  return base;
}).join(', ');

export const getReceiptOfferLine = (sale) => {
  const savings = Number(sale?.offerSavings);
  return Number.isFinite(savings) && savings > 0 ? `\nOffer savings: ${formatKsh(savings)}` : '';
};
