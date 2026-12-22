"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createCommerceCartLine } from "@/lib/commerce-cart.mjs";
import { normalizeStorefrontProducts } from "@/lib/commerce-storefront.mjs";
import "@/components/client/ClientMultiPage.css";

function money(value, config) {
  try { return new Intl.NumberFormat(config.business.locale || "en", { style: "currency", currency: config.business.currency || "ETB", maximumFractionDigits: 0 }).format(value); }
  catch { return (config.business.currency || "ETB") + " " + Number(value || 0).toLocaleString(); }
}

export default function ClientSimpleProductDetail({ product: initialProduct, config }) {
  const [product, setProduct] = useState(initialProduct);
  const [sizeId, setSizeId] = useState((initialProduct.sizes || [])[0]?.id || "");
  const [optionSelections, setOptionSelections] = useState({});
  const [quantity, setQuantity] = useState(1);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState("");
  const [image, setImage] = useState(initialProduct.image || "");
  const databaseOrdering = config.integrations?.ordering?.provider === "FrontendForge Store Orders (Supabase)" && Boolean(config.business?.storeSlug);
  const [loading, setLoading] = useState(databaseOrdering);
  const [loadError, setLoadError] = useState(false);
  const cartKey = config.slug + "-commerce-cart";
  const wishlistKey = config.slug + "-wishlist";

  useEffect(() => {
    if (!databaseOrdering) return undefined;
    const controller = new AbortController();
    setLoading(true);
    fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/products", {
      signal: controller.signal, credentials: "same-origin", cache: "no-store"
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "The connected product catalog could not be loaded.");
      const remote = normalizeStorefrontProducts(data.products || []).find((item) => item.slug === initialProduct.slug || item.slug === initialProduct.id);
      if (!remote) throw new Error("This product is no longer available in the connected store.");
      setProduct(remote);
      setSizeId((remote.sizes || [])[0]?.id || "");
      setImage(remote.image || "");
      setNotice("");
      setLoadError(false);
    }).catch((error) => {
      if (error.name !== "AbortError") { setLoadError(true); setNotice(error.message || "The live product could not be loaded."); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [databaseOrdering, config.business?.storeSlug, initialProduct.id, initialProduct.slug]);

  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  const groups = Array.isArray(product.options) ? product.options : [];
  const variant = sizes.find((item) => item.id === sizeId) || sizes[0] || null;
  const variantStock = variant && (variant.trackStock || typeof variant.stock === "number") ? Number(variant.stock || 0) : null;
  const productStock = product.globalStock === null || product.globalStock === undefined ? null : Number(product.globalStock);
  const stockLimits = [variantStock, productStock].filter((value) => value !== null && Number.isFinite(value));
  const stock = stockLimits.length ? Math.min(...stockLimits) : null;
  const selectedValues = groups.flatMap((group) => {
    const chosen = optionSelections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : "");
    const ids = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []);
    return group.values.filter((value) => ids.includes(value.id)).map((value) => ({ ...value, groupId: group.id }));
  });
  const optionPayload = useMemo(() => {
    const result = {};
    for (const group of groups) {
      const ids = selectedValues.filter((item) => item.groupId === group.id).map((item) => item.id);
      if (ids.length) result[group.id] = group.selection === "single" ? ids[0] : ids;
    }
    return result;
  }, [groups, selectedValues]);
  const missingRequired = groups.some((group) => group.required && !selectedValues.some((item) => item.groupId === group.id));
  const unitPrice = Number(product.price || 0) + Number(variant?.price || 0) + selectedValues.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const available = product.inStock !== false && variant?.enabled !== false && (stock === null || stock >= quantity) && !missingRequired && !loading && !loadError;

  useEffect(() => {
    try { setSaved(JSON.parse(localStorage.getItem(wishlistKey) || "[]").includes(product.id)); }
    catch { setSaved(false); }
  }, [wishlistKey, product.id]);

  function toggleWish() {
    let items = [];
    try { items = JSON.parse(localStorage.getItem(wishlistKey) || "[]"); } catch {}
    const next = items.includes(product.id) ? items.filter((id) => id !== product.id) : [...items, product.id];
    localStorage.setItem(wishlistKey, JSON.stringify(next));
    setSaved(next.includes(product.id));
  }

  function addToCart() {
    if (!available) return;
    try {
      const line = createCommerceCartLine(product, { variantId: variant?.id || "", options: optionPayload, quantity });
      let cart = [];
      try { cart = JSON.parse(localStorage.getItem(cartKey) || "[]"); } catch {}
      const existing = cart.find((item) => item.id === line.id);
      if (existing && line.trackStock && existing.quantity + quantity > line.stock) {
        setNotice("Only " + line.stock + " unit(s) are available for this variant.");
        return;
      }
      const next = existing
        ? cart.map((item) => item.id === line.id ? { ...item, quantity: item.quantity + quantity } : item)
        : cart.concat(line);
      localStorage.setItem(cartKey, JSON.stringify(next));
      setNotice(product.name + " added to your bag.");
    } catch (error) { setNotice(error.message || "This selection could not be added to your bag."); }
  }

  const phone = String(config.contact.whatsapp || config.contact.phone || "").replace(/\D/g, "");
  const enquiry = phone
    ? "https://wa.me/" + phone + "?text=" + encodeURIComponent("Hello " + config.brand.name + ", I would like to ask about " + product.name + ".")
    : "mailto:" + (config.contact.email || "") + "?subject=" + encodeURIComponent("Product enquiry — " + config.brand.name);
  const gallery = [product.image, ...(product.images || [])].filter(Boolean).filter((src, index, all) => all.indexOf(src) === index);

  return <main className="ff-simple-product" style={{ "--mp-primary": config.theme.primary, "--mp-secondary": config.theme.secondary, "--mp-bg": config.theme.background, "--mp-surface": config.theme.surface, "--mp-text": config.theme.text, "--mp-muted": config.theme.muted }}>
    <header><Link href="/" className="ff-simple-product-brand">{config.brand.name}</Link><nav><Link href="/shop">Shop</Link><Link href="/collections">Collections</Link><Link href="/about">About</Link><Link href="/contact">Contact</Link></nav><Link className="ff-simple-product-cart" href="/cart">View bag ↗</Link></header>
    <div className="ff-simple-product-grid">
      <div className="ff-simple-product-gallery">
        {image ? <img src={image} alt={product.alt || product.name}/> : <div>{product.emoji || "✦"}</div>}
        {gallery.length > 1 && <div className="ff-simple-product-thumbs">{gallery.slice(0, 6).map((src, index) => <button key={src + index} type="button" onClick={() => setImage(src)} aria-label={"View product image " + (index + 1)} aria-pressed={image === src}><img src={src} alt=""/></button>)}</div>}
      </div>
      <section className="ff-simple-product-info">
        <span>{product.category || config.templateLabel}</span><h1>{product.name}</h1><strong className="ff-simple-price">{money(unitPrice, config)}</strong><p>{product.description}</p>
        <small className="ff-simple-product-sku">SKU: {variant?.sku || product.sku || "Not assigned"}</small>
        {stock !== null && <small className="ff-simple-product-stock">{stock > 0 ? stock + " available" : "Out of stock"}</small>}
        {product.deliveryEligible === false && <small className="ff-simple-product-stock">Pickup only · Not eligible for delivery</small>}
        {sizes.length > 1 && <label>Choose a variant<select value={variant?.id || ""} onChange={(event) => setSizeId(event.target.value)}>{sizes.map((item) => <option key={item.id} value={item.id} disabled={item.enabled === false || (item.stock !== null && item.stock !== undefined && Number(item.stock) <= 0)}>{item.label} · {money(Number(product.price || 0) + Number(item.price || 0), config)}</option>)}</select></label>}
        {groups.map((group) => {
          const chosen = optionSelections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : "");
          const selectedIds = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []);
          return <fieldset key={group.id}><legend>{group.name}{group.required ? " *" : ""}</legend>
            {group.selection === "single"
              ? <select value={selectedIds[0] || ""} onChange={(event) => setOptionSelections((current) => ({ ...current, [group.id]: event.target.value }))}><option value="">Choose an option</option>{group.values.map((value) => <option key={value.id} value={value.id}>{value.label}{value.price ? " (+" + money(value.price, config) + ")" : ""}</option>)}</select>
              : group.values.map((value) => <label className="ff-addon" key={value.id}><input type="checkbox" checked={selectedIds.includes(value.id)} onChange={(event) => setOptionSelections((current) => ({ ...current, [group.id]: event.target.checked ? selectedIds.concat(value.id) : selectedIds.filter((id) => id !== value.id) }))}/><span>{value.label}</span><small>+{money(value.price, config)}</small></label>)}
          </fieldset>;
        })}
        <div className="ff-simple-qty"><span>Quantity</span><button type="button" onClick={() => setQuantity((value) => Math.max(1, value - 1))} aria-label="Decrease quantity">−</button><b>{quantity}</b><button type="button" disabled={stock !== null && quantity >= stock} onClick={() => setQuantity((value) => Math.min(stock === null ? 50 : stock, value + 1))} aria-label="Increase quantity">＋</button></div>
        <div className="ff-simple-product-actions"><button type="button" disabled={!available} onClick={addToCart}>{loading ? "Loading…" : stock !== null && stock <= 0 ? "Out of stock" : missingRequired ? "Choose required options" : "Add to bag · " + money(unitPrice * quantity, config)}</button><button type="button" className="secondary" onClick={toggleWish}>{saved ? "♥ Saved" : "♡ Save"}</button></div>
        {missingRequired && <p className="ff-simple-notice" role="status">Choose the required product options before adding this item.</p>}
        {notice && <p className="ff-simple-notice" role="status">{notice} <Link href="/cart">View bag ↗</Link></p>}
        <a className="ff-simple-enquire" href={enquiry} target={phone ? "_blank" : undefined} rel={phone ? "noreferrer" : undefined}>Ask the business about this item ↗</a>
        <small className="ff-simple-disclaimer">{databaseOrdering ? "Checkout checks the live catalog, selected options and current stock on the server." : "Availability, final pricing, fulfilment and payment are confirmed by " + config.brand.name + "."}</small>
      </section>
    </div>
  </main>;
}
