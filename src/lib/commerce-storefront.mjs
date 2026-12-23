import { normalizeCatalogProducts } from "./forge/catalog-model.mjs";

/**
 * Converts public Supabase product rows into the same catalog model used by
 * the Forge builder and product detail UI. Database UUIDs remain the order
 * identifiers; human-readable slugs remain the browser route identifiers.
 */
export function normalizeStorefrontProducts(rows = []) {
  if (!Array.isArray(rows)) throw new Error("Storefront products must be a list.");
  return rows.filter((row) => row && row.is_active !== false).map((row, index) => {
    const variants = (Array.isArray(row.product_variants) ? row.product_variants : [])
      .filter((variant) => variant && variant.is_active !== false)
      .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
      .map((variant) => ({
        id: variant.variant_key || variant.id,
        label: variant.label,
        sku: variant.sku,
        price: variant.price,
        stock: variant.stock,
        enabled: true
      }));
    const [product] = normalizeCatalogProducts([{
      id: row.slug || row.id || `product-${index + 1}`,
      name: row.name,
      sku: row.sku,
      category: row.category,
      description: row.description,
      price: row.price,
      image: row.image_url || row.images?.[0] || "",
      images: row.images || [],
      options: Array.isArray(row.option_groups) ? row.option_groups : [],
      variants,
      deliveryEligible: row.delivery_eligible !== false,
      inStock: row.is_active !== false
    }]);
    const globalStock = row.stock === null || row.stock === undefined ? null : Number(row.stock);
    return {
      ...product,
      id: String(row.id || product.id),
      slug: String(row.slug || product.id),
      sku: row.sku || product.sku,
      image: row.image_url || row.images?.[0] || product.image || "",
      images: Array.isArray(row.images) ? row.images : [],
      alt: product.alt || row.name,
      globalStock,
      inStock: product.inStock !== false && (globalStock === null || globalStock > 0),
      deliveryEligible: row.delivery_eligible !== false
    };
  });
}

/** Build the only fields accepted by the public order endpoint. Prices/totals
 * are intentionally excluded; the database recomputes them from its catalog.
 */
export function buildStorefrontOrderPayload(cart = [], customer = {}) {
  if (!Array.isArray(cart) || cart.length < 1) throw new Error("Your cart is empty.");
  return {
    customer: {
      name: String(customer.name || "").trim(),
      phone: String(customer.phone || "").trim(),
      email: String(customer.email || "").trim(),
      address: String(customer.address || "").trim(),
      notes: String(customer.notes || "").trim(),
      fulfillment: customer.fulfillment === "Delivery" || customer.fulfillment === "delivery" ? "delivery" : "pickup",
      ...(customer.paymentMethod || customer.payment_method ? { payment_method: customer.paymentMethod || customer.payment_method } : {})
    },
    items: cart.map((item) => {
      const productId = String(item.productId || item.product_id || "");
      const quantity = Number(item.quantity);
      if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        throw new Error("A cart item is missing its product identifier or has an invalid quantity.");
      }
      const line = { product_id: productId, quantity, options: item.options && typeof item.options === "object" ? item.options : {} };
      const variantKey = String(item.variantKey || item.variant_key || "").trim().toLowerCase();
      if (variantKey) line.variant_key = variantKey;
      return line;
    })
  };
}
