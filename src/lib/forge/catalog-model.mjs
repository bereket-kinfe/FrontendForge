const clean = (value, max = 120) => String(value ?? "").trim().slice(0, max);
const slug = (value) => clean(value, 100).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function stockValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error("Variant stock must be a whole number greater than or equal to zero, or left blank for untracked stock.");
  return parsed;
}

function priceValue(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${label} must be a valid amount greater than or equal to zero.`);
  return Math.round(parsed * 100) / 100;
}

function uniqueSku(value, fallback, seen, label) {
  const sku = clean(value, 48).toUpperCase().replace(/\s+/g, "-");
  if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(sku)) throw new Error(`${label} must use letters, numbers, dots, underscores, slashes or hyphens.`);
  if (seen.has(sku)) throw new Error(`SKU "${sku}" is used more than once. Product and variant SKUs must be unique.`);
  seen.add(sku);
  return sku || fallback;
}

export function createEmptyCatalogProduct(index = 0) {
  const sku = `ITEM-${String(index + 1).padStart(3, "0")}`;
  return {
    id: `new-item-${index + 1}`,
    name: "",
    sku,
    category: "Featured",
    description: "",
    price: 0,
    image: "",
    alt: "",
    emoji: "✦",
    deliveryEligible: true,
    variants: [{ id: "standard", label: "Standard", sku: `${sku}-STD`, price: 0, stock: null, enabled: true }],
    options: []
  };
}

export function normalizeCatalogProducts(input = []) {
  if (!Array.isArray(input)) throw new Error("Catalog products must be provided as a list.");
  if (input.length > 60) throw new Error("A client catalog can contain up to 60 products.");

  const seenSkus = new Set();
  const products = input.map((source, index) => {
    const product = source && typeof source === "object" && !Array.isArray(source) ? source : {};
    const name = clean(product.name, 90);
    if (!name) throw new Error(`Product ${index + 1} needs a name.`);
    const price = priceValue(product.price ?? 0, `Price for ${name}`);
    const base = slug(name).toUpperCase().replace(/-/g, "") || `ITEM${index + 1}`;
    const fallbackSku = `${base}-${String(index + 1).padStart(3, "0")}`;
    const skuCandidate = clean(product.sku, 48).toUpperCase().replace(/\s+/g, "-") || fallbackSku;
    const sku = uniqueSku(skuCandidate, fallbackSku, seenSkus, `SKU for ${name}`);

    let rawVariants = Array.isArray(product.variants) && product.variants.length
      ? product.variants
      : Array.isArray(product.sizes) && product.sizes.length
        ? product.sizes.map((item) => ({ ...item, price: price + Number(item.price || 0) }))
        : [{ id: "standard", label: "Standard", price, stock: null, enabled: true }];

    if (rawVariants.length > 40) throw new Error(`${name} can have up to 40 variants.`);
    const variantIds = new Set();
    const variants = rawVariants.map((item, variantIndex) => {
      const variant = item && typeof item === "object" ? item : {};
      const label = clean(variant.label || variant.name, 70) || `Variant ${variantIndex + 1}`;
      const variantBase = slug(label).toUpperCase().replace(/-/g, "") || `VAR${variantIndex + 1}`;
      const variantSku = uniqueSku(
        clean(variant.sku, 48).toUpperCase().replace(/\s+/g, "-") || `${sku}-${variantBase}`,
        `${sku}-VAR${variantIndex + 1}`,
        seenSkus,
        `Variant SKU for ${name}`
      );
      const id = slug(variant.id || label) || `variant-${variantIndex + 1}`;
      if (variantIds.has(id)) throw new Error(`Variant ID "${id}" is duplicated for ${name}.`);
      variantIds.add(id);
      return {
        id,
        label,
        sku: variantSku,
        price: priceValue(variant.price ?? price, `Price for ${name} / ${label}`),
        stock: stockValue(variant.stock),
        enabled: variant.enabled !== false
      };
    });

    let rawGroups = Array.isArray(product.options) ? product.options : [];
    if (!rawGroups.length && Array.isArray(product.addons) && product.addons.length) {
      rawGroups = [{ id: "extras", name: "Optional extras", selection: "multiple", required: false, values: product.addons }];
    }
    if (rawGroups.length > 12) throw new Error(`${name} can have up to 12 option groups.`);
    const optionGroupIds = new Set();
    const options = rawGroups.map((group, groupIndex) => {
      const optionGroup = group && typeof group === "object" ? group : {};
      const groupName = clean(optionGroup.name || optionGroup.label, 70) || `Options ${groupIndex + 1}`;
      const groupId = slug(optionGroup.id || groupName) || `options-${groupIndex + 1}`;
      if (optionGroupIds.has(groupId)) throw new Error(`Option group ID "${groupId}" is duplicated for ${name}.`);
      optionGroupIds.add(groupId);
      const rawValues = Array.isArray(optionGroup.values) ? optionGroup.values : [];
      if (rawValues.length > 30) throw new Error(`Option group "${groupName}" for ${name} can have up to 30 values.`);
      const valueIds = new Set();
      const values = rawValues.map((value, valueIndex) => ({
        id: slug(value?.id || value?.label) || `choice-${valueIndex + 1}`,
        label: clean(value?.label, 70),
        price: priceValue(value?.price ?? 0, `Option price for ${groupName}`)
      })).filter((value) => value.label);
      if (!values.length) throw new Error(`Option group "${groupName}" for ${name} needs at least one value.`);
      for (const value of values) {
        if (valueIds.has(value.id)) throw new Error(`Option value ID "${value.id}" is duplicated in "${groupName}".`);
        valueIds.add(value.id);
      }
      return {
        id: groupId,
        name: groupName,
        selection: optionGroup.selection === "single" ? "single" : "multiple",
        required: Boolean(optionGroup.required),
        values
      };
    });

    const enabledVariants = variants.filter((variant) => variant.enabled);
    const hasTrackedVariantStock = variants.some((variant) => variant.stock !== null);
    const inStock = enabledVariants.length === 0
      ? false
      : hasTrackedVariantStock
        ? enabledVariants.some((variant) => variant.stock === null || variant.stock > 0)
        : product.inStock !== false;
    const sizes = variants.map((variant) => ({
      id: variant.id,
      label: variant.label,
      sku: variant.sku,
      price: Math.round((variant.price - price) * 100) / 100,
      stock: variant.stock,
      trackStock: variant.stock !== null,
      enabled: variant.enabled
    }));
    const addons = options.flatMap((group) => group.values.map((value) => ({
      ...value,
      id: `${group.id}-${value.id}`,
      groupId: group.id,
      groupName: group.name
    })));

    return {
      ...product,
      id: slug(product.id || name) || `item-${index + 1}`,
      name,
      sku,
      category: clean(product.category, 50) || "Featured",
      description: clean(product.description, 220),
      price,
      emoji: clean(product.emoji, 8) || "✦",
      image: clean(product.image, 1000),
      alt: clean(product.alt || name, 90),
      deliveryEligible: product.deliveryEligible !== false,
      variants,
      options,
      sizes,
      addons,
      inStock
    };
  });

  const productIds = new Set();
  for (const product of products) {
    if (productIds.has(product.id)) throw new Error(`Product ID "${product.id}" is duplicated. Rename one of the products.`);
    productIds.add(product.id);
  }
  return products;
}
