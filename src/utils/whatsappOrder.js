// Shared by the checkout "Order via WhatsApp" button and the per-product WhatsApp buttons.
export const WHATSAPP_ORDER_NUMBER = "254753380900";

export const createWhatsAppOrderId = () => `LOR-${Date.now().toString().substring(7)}`;

const formatItemName = (item) => (item.size ? `${item.name} (${item.size})` : item.name);

export const buildWhatsAppOrderMessage = (orderId, items, total, productUrl = "") => {
  let message = `Hello Loris Kenya, I would like to place an order (${orderId}):\n\n`;

  message += `*Order Details*\n`;
  message += `------------------\n\n`;

  items.forEach((item, index) => {
    message += `${index + 1}) ${formatItemName(item)} x${item.quantity} - KSh ${
      (item.price || item.selling_price) * item.quantity
    }\n`;
  });

  message += `\n*Order Summary*\n`;
  message += `Total: KSh ${total}\n\n`;

  if (productUrl) message += `Product link: ${productUrl}\n`;

  return message;
};

export const getWhatsAppOrderUrl = (message) => (
  `https://wa.me/${WHATSAPP_ORDER_NUMBER}?text=${encodeURIComponent(message)}`
);
