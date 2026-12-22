function stockValue(variant) {
  if (!variant) return null;
  if (variant.trackStock === true) return Number(variant.stock ?? 0);
  if (variant.stock === null || variant.stock === undefined || variant.stock === "") return null;
  return Number(variant.stock);
}

export function createCommerceCartLine(product, { variantId = "", options = {}, quantity = 1 } = {}) {
  const variants = Array.isArray(product.sizes) ? product.sizes : [];
  const variant = variantId
    ? variants.find((item) => item.id === variantId)
    : variants.length === 1 ? variants[0] : null;
  if (variants.length > 1 && !variant) throw new Error("Choose a product variant before adding it to your bag.");
  if (variantId && !variant) throw new Error("The selected product variant is no longer available.");
  if (variant?.enabled === false) throw new Error("This product variant is unavailable.");
  if (product.inStock === false) throw new Error("This product is currently unavailable.");

  const selectedOptions = {};
  const selectedValues = [];
  const groups = Array.isArray(product.options) ? product.options : [];
  for (const group of groups) {
    const raw = options?.[group.id];
    const ids = group.selection === "single"
      ? (typeof raw === "string" && raw ? [raw] : [])
      : (Array.isArray(raw) ? [...new Set(raw)] : []);
    if (group.required && !ids.length) throw new Error(`Choose an option for ${group.name}.`);
    if (group.selection === "single" && ids.length > 1) throw new Error(`Choose one value for ${group.name}.`);
    if (ids.length > (group.selection === "single" ? 1 : 30)) throw new Error(`Too many choices in ${group.name}.`);
    const values = ids.map((id) => group.values.find((value) => value.id === id));
    if (values.some((value) => !value)) throw new Error(`A selected value in ${group.name} is no longer available.`);
    if (ids.length) {
      selectedOptions[group.id] = group.selection === "single" ? ids[0] : ids;
      for (const value of values) selectedValues.push({ ...value, groupId: group.id, groupName: group.name });
    }
  }

  const variantStock = stockValue(variant);
  const globalStock = product.globalStock === null || product.globalStock === undefined ? null : Number(product.globalStock);
  const trackedLimits = [variantStock, globalStock].filter((value) => value !== null && Number.isFinite(value));
  const trackedStock = trackedLimits.length ? Math.min(...trackedLimits) : null;
  const stockTracked = trackedStock !== null;
  const requestedQuantity = Number(quantity);
  if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1 || requestedQuantity > 99) {
    throw new Error("Choose a quantity between 1 and 99.");
  }
  if (stockTracked && trackedStock < requestedQuantity) throw new Error("The selected variant does not have enough stock.");

  const variantDelta = Number(variant?.price || 0);
  const optionTotal = selectedValues.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const price = Number(product.price || 0) + variantDelta + optionTotal;
  const variantKey = variant?.id || "";
  const optionKey = selectedValues.map((item) => `${item.groupId}:${item.id}`).sort();
  const id = [product.id, variantKey, ...optionKey].filter(Boolean).join("--");
  const optionLabels = selectedValues.map((item) => item.label);
  const name = product.name + (variant ? ` · ${variant.label}` : "") + optionLabels.map((label) => ` · ${label}`).join("");

  return {
    id,
    productId: product.id,
    variantKey,
    options: selectedOptions,
    selectedOptionSnapshot: selectedValues.map(({ id: valueId, label, price: valuePrice, groupId, groupName }) => ({
      groupId, groupName, id: valueId, label, price: Number(valuePrice || 0)
    })),
    name,
    sku: variant?.sku || product.sku || "",
    price: Math.round(price * 100) / 100,
    image: product.image || "",
    quantity: requestedQuantity,
    deliveryEligible: product.deliveryEligible !== false,
    trackStock: stockTracked,
    stock: trackedStock
  };
}

export function addCommerceItem(cart, product) {
  let line;
  try {
    line = createCommerceCartLine(product);
  } catch {
    return cart;
  }
  const existing = cart.find((item) => item.id === line.id);
  if (existing) {
    if (line.trackStock && Number(existing.quantity || 0) + 1 > line.stock) return cart;
    return cart.map((item) => item.id === line.id ? { ...item, quantity: item.quantity + 1 } : item);
  }
  return [...cart, line];
}

export function changeCommerceQuantity(cart, id, amount) {
  return cart.map((item) => {
    if (item.id !== id) return item;
    const maximum = item.trackStock ? Number(item.stock || 0) : Number.POSITIVE_INFINITY;
    return { ...item, quantity: Math.min(maximum, Math.max(0, item.quantity + amount)) };
  }).filter((item) => item.quantity > 0);
}

export function commerceCartTotals(cart) {
  return cart.reduce((result, item) => ({
    count: result.count + item.quantity,
    subtotal: result.subtotal + item.price * item.quantity
  }), { count: 0, subtotal: 0 });
}

export function filterCommerceProducts(products, category = "All", query = "") {
  const term = query.toLowerCase().trim();
  return products.filter((product) =>
    (category === "All" || (product.category || "Featured") === category) &&
    `${product.name} ${product.description || ""}`.toLowerCase().includes(term)
  );
}
