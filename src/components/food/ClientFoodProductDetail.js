"use client";

import Link from "next/link";
import { useState } from "react";
import { addOrIncrementCartItem } from "@/lib/cart.mjs";
import "@/components/client/ClientMultiPage.css";

function money(value, config) {
  try {
    return new Intl.NumberFormat(config.business.locale || "en", {
      style: "currency",
      currency: config.business.currency || "ETB",
      maximumFractionDigits: 0
    }).format(value);
  } catch {
    return `${config.business.currency || "ETB"} ${Number(value || 0).toLocaleString()}`;
  }
}

export default function ClientFoodProductDetail({ product, config, navigation = [] }) {
  const sizes = product.sizes?.length ? product.sizes : [{ id: "regular", label: "Regular", price: 0 }];
  const addons = Array.isArray(product.addons) ? product.addons : [];
  const optionGroups = Array.isArray(product.options) && product.options.length ? product.options : addons.length ? [{ id: "extras", name: "Optional extras", selection: "multiple", required: false, values: addons }] : [];
  const [sizeId, setSizeId] = useState(sizes[0]?.id || "regular");
  const [optionSelections, setOptionSelections] = useState({});
  const [quantity, setQuantity] = useState(1);
  const [cartCount, setCartCount] = useState(0);
  const [notice, setNotice] = useState("");
  const selectedSize = sizes.find((item) => item.id === sizeId) || sizes[0];
  const stockTracked = selectedSize?.trackStock || typeof selectedSize?.stock === "number";
  const selectedStock = stockTracked ? Number(selectedSize.stock || 0) : null;
  const selectedOptionValues = optionGroups.flatMap((group) => {
    const chosen = optionSelections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : "");
    const ids = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []);
    return group.values.filter((value) => ids.includes(value.id)).map((value) => ({ ...value, groupId: group.id }));
  });
  const missingRequiredOption = optionGroups.some((group) => group.required && !selectedOptionValues.some((value) => value.groupId === group.id));
  const canAddToOrder = product.inStock !== false && selectedSize?.enabled !== false && (!stockTracked || selectedStock >= quantity) && !missingRequiredOption;
  const unitPrice = Number(product.price || 0) + Number(selectedSize?.price || 0) + selectedOptionValues.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const cartKey = `food-order-${config.slug}-cart`;
  const orderHref = config.orderEnabled ? `/order/${config.slug}` : "/menu#menu";

  function addToOrder() {
    if (!canAddToOrder) return;
    let current = [];
    try {
      const stored = JSON.parse(localStorage.getItem(cartKey) || "[]");
      current = Array.isArray(stored) ? stored : [];
    } catch {
      current = [];
    }
    const lineId = [product.id, sizeId, ...selectedOptionValues.map((item) => `${item.groupId}:${item.id}`).sort()].join("__");
    const item = {
      id: lineId,
      productId: product.id,
      name: product.name,
      unitPrice,
      currency: config.business.currency || "ETB",
      sizeLabel: selectedSize?.label || "Regular",
      addonLabels: selectedOptionValues.map((option) => option.label),
      sku: selectedSize?.sku || product.sku || "",
      deliveryEligible: product.deliveryEligible !== false,
      trackStock: stockTracked,
      stock: selectedStock,
      quantity,
      emoji: product.emoji || "🍽️"
    };
    const existing = current.find((entry) => entry.id === item.id);
    if (stockTracked && Number(existing?.quantity || 0) + quantity > selectedStock) { setNotice(`Only ${selectedStock} unit(s) are available for this variant.`); return; }
    const next = addOrIncrementCartItem(current, item);
    localStorage.setItem(cartKey, JSON.stringify(next));
    setCartCount(next.reduce((sum, entry) => sum + Number(entry.quantity || 1), 0));
    setNotice(`${product.name} added to your order.`);
  }

  return <main className="ff-food-detail" style={{
    "--mp-primary": config.theme.primary,
    "--mp-secondary": config.theme.secondary,
    "--mp-bg": config.theme.background,
    "--mp-surface": config.theme.surface,
    "--mp-text": config.theme.text,
    "--mp-muted": config.theme.muted,
    "--mp-accent": config.theme.accent
  }}>
    <header className="ff-food-detail-header">
      <Link href="/" className="ff-food-detail-brand">{config.brand.name}</Link>
      <nav aria-label="Food store navigation">
        <Link href="/">Home</Link>
        {navigation.map((item) => <Link href={item.href} key={item.href}>{item.label}</Link>)}
      </nav>
      <Link className="ff-food-detail-bag" href={orderHref}>Your order {cartCount ? `(${cartCount})` : "↗"}</Link>
    </header>
    <div className="ff-food-detail-grid">
      <div className="ff-food-detail-image">
        {product.image ? <img src={product.image} alt={product.alt || product.name}/> : <span>{product.emoji || "🍽️"}</span>}
      </div>
      <section className="ff-food-detail-info">
        <Link className="ff-food-detail-back" href="/menu">← Back to menu</Link>
        <span className="ff-page-eyebrow">{product.category || config.templateLabel}</span>
        <h1>{product.name}</h1>
        <strong className="ff-food-detail-price">{money(unitPrice, config)}</strong>
        <p>{product.description}</p><small className="ff-simple-product-sku">SKU: {selectedSize?.sku || product.sku || "Not assigned"}</small>{stockTracked && <small className="ff-simple-product-stock">{selectedStock > 0 ? `${selectedStock} available` : "Out of stock"}</small>}{product.deliveryEligible === false && <small className="ff-simple-product-stock">Pickup only · Not eligible for delivery</small>}
        <label className="ff-food-detail-field">Size / serving
          <select value={sizeId} onChange={(event) => setSizeId(event.target.value)}>
            {sizes.map((item) => <option key={item.id} value={item.id}>{item.label}{item.price ? ` (+${money(item.price, config)})` : ""}</option>)}
          </select>
        </label>
        {optionGroups.map((group) => { const chosen = optionSelections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : ""); const selectedIds = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []); return <fieldset className="ff-food-detail-addons" key={group.id}><legend>{group.name}{group.required ? " *" : ""}</legend>{group.selection === "single" ? <select value={selectedIds[0] || ""} onChange={(event) => setOptionSelections((current) => ({ ...current, [group.id]: event.target.value }))}><option value="">Choose an option</option>{group.values.map((value) => <option key={value.id} value={value.id}>{value.label}{value.price ? ` (+${money(value.price, config)})` : ""}</option>)}</select> : group.values.map((value) => <label key={value.id}><input type="checkbox" checked={selectedIds.includes(value.id)} onChange={(event) => setOptionSelections((current) => ({ ...current, [group.id]: event.target.checked ? [...selectedIds, value.id] : selectedIds.filter((id) => id !== value.id) }))}/><span>{value.label}</span><small>+{money(value.price, config)}</small></label>)}</fieldset>; })}
        <div className="ff-food-detail-qty"><span>Quantity</span><button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))}>−</button><b>{quantity}</b><button type="button" aria-label="Increase quantity" disabled={stockTracked && quantity >= selectedStock} onClick={() => setQuantity((value) => Math.min(stockTracked ? selectedStock : 50, value + 1))}>＋</button></div>
        <button className="ff-food-detail-add" type="button" disabled={!canAddToOrder} onClick={addToOrder}>{stockTracked && selectedStock <= 0 ? "Out of stock" : !canAddToOrder ? "Stock limit / options required" : `Add to order · ${money(unitPrice * quantity, config)} ↗`}</button>
        {missingRequiredOption && <p className="ff-food-detail-notice" role="status">Choose the required options before adding this item.</p>}{notice && <p className="ff-food-detail-notice" role="status">{notice} <Link href={orderHref}>View your order</Link></p>}
        <small className="ff-food-detail-disclaimer">Orders are enquiries until {config.brand.name} confirms availability, collection or delivery details.</small>
      </section>
    </div>
  </main>;
}
