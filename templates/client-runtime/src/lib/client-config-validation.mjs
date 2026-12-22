const HEX = /^#[0-9a-fA-F]{6}$/;
const allowedFonts = ["Manrope + DM Sans", "DM Sans", "Georgia + DM Sans", "System sans-serif"];
const allowedStyles = {
  header: ["standard", "centered", "bold"],
  hero: ["split", "centered", "photo-led"],
  catalog: ["cards", "list", "editorial"],
  buttons: ["pill", "rounded", "square"]
};

function text(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function slug(value, max = 70) {
  return text(value, max).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function localOrHttpsUrl(value, max = 1000) {
  const candidate = text(value, max);
  if (!candidate) return "";
  if (candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function number(value, label, errors, min = 0, max = 1_000_000_000) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    errors.push(`${label} must be a number between ${min} and ${max}.`);
    return min;
  }
  return Math.round(parsed * 100) / 100;
}

function skuValue(value, fallback, seen, label, errors) {
  const sku = text(value, 48).toUpperCase().replace(/\s+/g, "-") || fallback;
  if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(sku)) errors.push(`${label} must use letters, numbers, dots, underscores, slashes or hyphens.`);
  if (seen.has(sku)) errors.push(`SKU "${sku}" is used more than once.`);
  seen.add(sku);
  return sku;
}

function normalizeVariants(product, name, basePrice, productSku, seenSkus, errors) {
  const hasStructuredVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const legacySizes = Array.isArray(product.sizes) ? product.sizes : [];
  const raw = hasStructuredVariants
    ? product.variants
    : legacySizes.length
      ? legacySizes.map((item) => ({ ...item, price: basePrice + Number(item?.price || 0) }))
      : [{ id: "standard", label: "Standard", price: basePrice, stock: null, enabled: true }];
  if (raw.length > 40) errors.push(`${name} cannot contain more than 40 variants.`);
  const variantIds = new Set();

  return raw.slice(0, 40).map((variant, index) => {
    const item = variant && typeof variant === "object" && !Array.isArray(variant) ? variant : {};
    const label = text(item.label || item.name, 70) || `Variant ${index + 1}`;
    const variantId = slug(item.id || label) || `variant-${index + 1}`;
    if (variantIds.has(variantId)) errors.push(`Variant ID "${variantId}" is duplicated for ${name}.`);
    variantIds.add(variantId);
    const variantSku = skuValue(item.sku, `${productSku}-${slug(label, 18).toUpperCase().replace(/-/g, "") || index + 1}`, seenSkus, `SKU for ${name} / ${label}`, errors);
    const price = number(item.price ?? basePrice, `Price for ${name} / ${label}`, errors);
    let stock = null;
    if (item.stock !== null && item.stock !== undefined && item.stock !== "") {
      const parsed = Number(item.stock);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2_000_000_000) errors.push(`Stock for ${name} / ${label} must be a non-negative whole number or blank for untracked stock.`);
      else stock = parsed;
    }
    return { id: variantId, label, sku: variantSku, price, stock, enabled: item.enabled !== false };
  });
}

function normalizeOptionGroups(product, name, errors) {
  let raw = Array.isArray(product.options) ? product.options : [];
  if (!raw.length && Array.isArray(product.addons) && product.addons.length) {
    raw = [{ id: "extras", name: "Optional extras", selection: "multiple", required: false, values: product.addons }];
  }
  if (raw.length > 12) errors.push(`${name} can have up to 12 option groups.`);
  const groupIds = new Set();
  return raw.slice(0, 12).map((group, groupIndex) => {
    const source = group && typeof group === "object" && !Array.isArray(group) ? group : {};
    const groupName = text(source.name || source.label, 70) || `Options ${groupIndex + 1}`;
    const groupId = slug(source.id || groupName) || `options-${groupIndex + 1}`;
    if (groupIds.has(groupId)) errors.push(`Option group ID "${groupId}" is duplicated for ${name}.`);
    groupIds.add(groupId);
    const valuesInput = Array.isArray(source.values) ? source.values : [];
    if (valuesInput.length > 30) errors.push(`Option group "${groupName}" for ${name} can have up to 30 values.`);
    const values = valuesInput.slice(0, 30).map((value, valueIndex) => {
      const item = value && typeof value === "object" && !Array.isArray(value) ? value : {};
      const label = text(item.label, 70);
      if (!label) errors.push(`Every value in option group "${groupName}" for ${name} needs a label.`);
      return {
        id: slug(item.id || label) || `choice-${valueIndex + 1}`,
        label,
        price: number(item.price ?? 0, `Option price for ${groupName}`, errors)
      };
    }).filter((value) => value.label);
    if (!values.length) errors.push(`Option group "${groupName}" for ${name} needs at least one value.`);
    const ids = new Set();
    for (const value of values) {
      if (ids.has(value.id)) errors.push(`Option value ID "${value.id}" is duplicated in "${groupName}".`);
      ids.add(value.id);
    }
    return {
      id: groupId,
      name: groupName,
      selection: source.selection === "single" ? "single" : "multiple",
      required: Boolean(source.required),
      values
    };
  });
}

export function validateClientEditableConfig(current, incoming) {
  const errors = [];
  if (!current || !incoming || typeof incoming !== "object") {
    return { ok: false, errors: ["A client configuration object is required."] };
  }

  const brand = {
    ...current.brand,
    name: text(incoming.brand?.name, 80),
    tagline: text(incoming.brand?.tagline, 150),
    description: text(incoming.brand?.description, 600),
    logoUrl: localOrHttpsUrl(incoming.brand?.logoUrl),
    heroImageUrl: localOrHttpsUrl(incoming.brand?.heroImageUrl),
    galleryImages: Array.isArray(incoming.brand?.galleryImages)
      ? incoming.brand.galleryImages.slice(0, 12).map((url) => localOrHttpsUrl(url)).filter(Boolean)
      : []
  };
  if (brand.name.length < 2) errors.push("Brand name must contain at least 2 characters.");
  if (!HEX.test(incoming.theme?.primary || "")) errors.push("Primary color must be a six-digit hex color.");

  const theme = { ...current.theme };
  for (const key of ["primary", "secondary", "background", "surface", "text", "muted", "accent"]) {
    const value = text(incoming.theme?.[key], 7);
    if (!HEX.test(value)) errors.push(`${key} must be a six-digit hex color.`);
    else theme[key] = value.toUpperCase();
  }

  const requestedFulfillment = Array.isArray(incoming.business?.fulfillment)
    ? incoming.business.fulfillment
    : Array.isArray(current.business?.fulfillment) ? current.business.fulfillment : ["pickup"];
  const fulfillment = [...new Set(requestedFulfillment.filter((item) => item === "pickup" || item === "delivery"))];
  if (!fulfillment.length) errors.push("Choose at least one available fulfilment method: pickup or delivery.");

  const business = {
    ...current.business,
    address: text(incoming.business?.address, 250),
    hours: text(incoming.business?.hours, 250),
    currency: text(incoming.business?.currency || current.business.currency, 3).toUpperCase(),
    deliveryFee: number(incoming.business?.deliveryFee ?? current.business.deliveryFee, "Delivery fee", errors),
    minimumOrderValue: number(incoming.business?.minimumOrderValue ?? current.business.minimumOrderValue ?? 0, "Minimum order value", errors),
    freeDeliveryThreshold: number(incoming.business?.freeDeliveryThreshold ?? current.business.freeDeliveryThreshold ?? 0, "Free-delivery threshold", errors),
    storeSlug: slug(incoming.business?.storeSlug ?? current.business?.storeSlug ?? "", 70),
    fulfillment,
    locale: text(incoming.business?.locale || current.business.locale, 20)
  };
  if (!/^[A-Z]{3}$/.test(business.currency)) errors.push("Currency must be a 3-letter ISO currency code, such as ETB or USD.");

  const contact = {
    ...current.contact,
    phone: text(incoming.contact?.phone, 40),
    whatsapp: text(incoming.contact?.whatsapp, 40),
    email: text(incoming.contact?.email, 120),
    website: localOrHttpsUrl(incoming.contact?.website)
  };
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) errors.push("Contact email is not valid.");

  if (!Array.isArray(incoming.products) || incoming.products.length > 60) {
    errors.push("Products must be an array containing no more than 60 items.");
  }
  const ids = new Set();
  const seenSkus = new Set();
  const products = (Array.isArray(incoming.products) ? incoming.products : []).slice(0, 60).map((product, index) => {
    const source = product && typeof product === "object" && !Array.isArray(product) ? product : {};
    const { _catalogJsonError, _variantsJsonError, _optionsJsonError, ...safeSource } = source;
    const name = text(source.name, 90);
    if (!name) errors.push(`Product ${index + 1} needs a name.`);
    const id = slug(source.id || `item-${index + 1}`) || `item-${index + 1}`;
    if (ids.has(id)) errors.push(`Product ID "${id}" is duplicated.`);
    ids.add(id);
    if (source._catalogJsonError || source._variantsJsonError || source._optionsJsonError) errors.push(`Fix the structured catalog JSON for ${name || `Product ${index + 1}`} before saving.`);
    const price = number(source.price, `${name || `Product ${index + 1}`} price`, errors);
    const fallbackSku = `${slug(name, 30).toUpperCase().replace(/-/g, "") || `ITEM${index + 1}`}-${String(index + 1).padStart(3, "0")}`;
    const sku = skuValue(source.sku, fallbackSku, seenSkus, `SKU for ${name || `Product ${index + 1}`}`, errors);
    const variants = normalizeVariants(source, name || `Product ${index + 1}`, price, sku, seenSkus, errors);
    const options = normalizeOptionGroups(source, name || `Product ${index + 1}`, errors);
    const enabledVariants = variants.filter((variant) => variant.enabled);
    const hasTrackedStock = variants.some((variant) => variant.stock !== null);
    const inStock = enabledVariants.length === 0 ? false
      : hasTrackedStock ? enabledVariants.some((variant) => variant.stock === null || variant.stock > 0)
      : source.inStock !== false;
    const sizes = variants.map((variant) => ({
      id: variant.id, label: variant.label, sku: variant.sku,
      price: Math.round((variant.price - price) * 100) / 100,
      stock: variant.stock, trackStock: variant.stock !== null, enabled: variant.enabled
    }));
    const addons = options.flatMap((group) => group.values.map((value) => ({
      ...value, id: `${group.id}-${value.id}`, groupId: group.id, groupName: group.name
    })));

    return {
      ...current.products?.[index],
      ...safeSource,
      id,
      name,
      sku,
      category: text(source.category, 50) || "Featured",
      description: text(source.description, 220),
      price,
      image: localOrHttpsUrl(source.image),
      alt: text(source.alt || name, 120),
      dimensions: text(source.dimensions, 100),
      materials: text(source.materials, 100),
      emoji: text(source.emoji, 8) || "✦",
      deliveryEligible: source.deliveryEligible !== false,
      variants,
      options,
      sizes,
      addons,
      inStock
    };
  });

  const componentStyles = { ...current.componentStyles };
  for (const [key, choices] of Object.entries(allowedStyles)) {
    const value = text(incoming.componentStyles?.[key] || current.componentStyles?.[key], 30);
    if (!choices.includes(value)) errors.push(`Unsupported ${key} style: ${value}.`);
    else componentStyles[key] = value;
  }
  const font = allowedFonts.includes(incoming.font) ? incoming.font : current.font;

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    config: { ...current, brand, theme, business, contact, products, componentStyles, font }
  };
}
