export function addCommerceItem(cart, product) {
  const variant = Array.isArray(product.sizes) && product.sizes.length === 1 ? product.sizes[0] : null;
  const stockTracked = Boolean(variant?.trackStock || typeof variant?.stock === "number");
  const stock = stockTracked ? Number(variant.stock || 0) : null;
  if (product.inStock === false || variant?.enabled === false || (stockTracked && stock <= 0)) return cart;
  const id = product.id;
  const existing = cart.find((item) => item.id === id);
  if (existing) {
    if (stockTracked && existing.quantity >= stock) return cart;
    return cart.map((item) => item.id === id ? { ...item, quantity: item.quantity + 1 } : item);
  }
  const price = Number(product.price || 0) + Number(variant?.price || 0);
  return [...cart, {
    id,
    productId: product.id,
    name: product.name + (variant ? ` · ${variant.label}` : ""),
    sku: variant?.sku || product.sku || "",
    price,
    image: product.image || "",
    quantity: 1,
    deliveryEligible: product.deliveryEligible !== false,
    trackStock: stockTracked,
    stock,
    variantId: variant?.id || ""
  }];
}

export function changeCommerceQuantity(cart, id, amount) {
  return cart.map((item) => {
    if (item.id !== id) return item;
    const maximum = item.trackStock ? Number(item.stock || 0) : Number.POSITIVE_INFINITY;
    return { ...item, quantity: Math.min(maximum, Math.max(0, item.quantity + amount)) };
  }).filter((item) => item.quantity > 0);
}

export function commerceCartTotals(cart) {
  return cart.reduce((result, item) => ({ count: result.count + item.quantity, subtotal: result.subtotal + item.price * item.quantity }), { count: 0, subtotal: 0 });
}

export function filterCommerceProducts(products, category = "All", query = "") {
  const term = query.toLowerCase().trim();
  return products.filter((product) => (category === "All" || (product.category || "Featured") === category) && `${product.name} ${product.description || ""}`.toLowerCase().includes(term));
}
