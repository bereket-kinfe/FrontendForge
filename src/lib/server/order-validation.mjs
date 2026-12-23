const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OPTION_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const cut = (value, max) => String(value ?? "").trim().slice(0, max);

function normalizeSelectedOptions(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, options: {} };
  const entries = Object.entries(value);
  if (entries.length > 12) return { ok: false, options: {} };
  const options = {};
  for (const [keyInput, selected] of entries) {
    const key = cut(keyInput, 70);
    if (!OPTION_KEY.test(key)) return { ok: false, options: {} };
    if (typeof selected === "string") {
      const item = cut(selected, 70);
      if (!OPTION_KEY.test(item)) return { ok: false, options: {} };
      options[key] = item;
    } else if (Array.isArray(selected) && selected.length <= 30 && selected.every((item) => typeof item === "string" && OPTION_KEY.test(cut(item, 70)))) {
      options[key] = [...new Set(selected.map((item) => cut(item, 70)))];
    } else {
      return { ok: false, options: {} };
    }
  }
  return { ok: true, options };
}

export function normalizePublicOrderPayload(input = {}) {
  const customerInput = input?.customer && typeof input.customer === "object" && !Array.isArray(input.customer) ? input.customer : {};
  const customer = {
    name: cut(customerInput.name, 120),
    phone: cut(customerInput.phone, 40),
    email: cut(customerInput.email, 254),
    address: cut(customerInput.address, 500),
    notes: cut(customerInput.notes, 1000),
    fulfillment: customerInput.fulfillment === "delivery" ? "delivery" : "pickup"
  };
  if (customerInput.payment_method !== undefined) {
    const paymentMethod = String(customerInput.payment_method || "");
    if (!["chapa", "pay_at_pickup", "cash_on_delivery", "bank_transfer"].includes(paymentMethod)) {
      return { ok: false, error: "Choose a supported payment method." };
    }
    customer.payment_method = paymentMethod;
  }
  if (customer.name.length < 2 || customer.phone.length < 5) return { ok: false, error: "Enter a valid customer name and phone number." };
  if (customer.email && !EMAIL.test(customer.email)) return { ok: false, error: "Enter a valid email address." };
  if (customer.fulfillment === "delivery" && !customer.address) return { ok: false, error: "A delivery address is required." };
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 40) return { ok: false, error: "An order must contain between 1 and 40 items." };

  const items = [];
  for (const entry of input.items) {
    const productId = String(entry?.product_id || "");
    const quantity = Number(entry?.quantity);
    if (!UUID.test(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return { ok: false, error: "An order item has an invalid product or quantity." };
    }
    const normalizedOptions = normalizeSelectedOptions(entry.options ?? {});
    if (!normalizedOptions.ok) return { ok: false, error: "An order item contains invalid product option selections." };
    const item = { product_id: productId, quantity, options: normalizedOptions.options };
    const variantKey = cut(entry.variant_key ?? entry.variant_id, 70).toLowerCase();
    if (variantKey) {
      if (!OPTION_KEY.test(variantKey)) return { ok: false, error: "An order item contains an invalid product variant." };
      item.variant_key = variantKey;
    }
    items.push(item);
  }
  return { ok: true, customer, items };
}
