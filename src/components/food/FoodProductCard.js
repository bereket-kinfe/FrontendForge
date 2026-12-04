"use client";

import Image from "next/image";
import { useState } from "react";

export default function FoodProductCard({ product, currency, onAdd, primary }) {
  const variants = Array.isArray(product.sizes) && product.sizes.length ? product.sizes : [{ id: "standard", label: "Standard", price: 0 }];
  const optionGroups = Array.isArray(product.options) && product.options.length
    ? product.options
    : Array.isArray(product.addons) && product.addons.length
      ? [{ id: "extras", name: "Optional extras", selection: "multiple", required: false, values: product.addons }]
      : [];
  const [variantId, setVariantId] = useState(variants[0].id);
  const [selections, setSelections] = useState({});
  const variant = variants.find((entry) => entry.id === variantId) || variants[0];
  const chosenValues = optionGroups.flatMap((group) => {
    const chosen = selections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : "");
    const chosenIds = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []);
    return group.values.filter((value) => chosenIds.includes(value.id)).map((value) => ({ ...value, groupId: group.id }));
  });
  const missingRequired = optionGroups.some((group) => group.required && !chosenValues.some((value) => value.groupId === group.id));
  const stockTracked = variant?.trackStock || typeof variant?.stock === "number";
  const stock = stockTracked ? Number(variant.stock || 0) : null;
  const unitPrice = Number(product.price || 0) + Number(variant?.price || 0) + chosenValues.reduce((total, value) => total + Number(value.price || 0), 0);
  const unavailable = product.inStock === false || variant?.enabled === false || (stockTracked && stock <= 0);

  function add() {
    if (unavailable || missingRequired) return;
    const optionIds = chosenValues.map((value) => `${value.groupId}:${value.id}`).sort();
    onAdd({
      id: [product.id, variantId, ...optionIds].join("__"),
      productId: product.id,
      name: product.name,
      unitPrice,
      currency,
      sku: variant?.sku || product.sku || "",
      sizeLabel: variant?.label || "Standard",
      addonLabels: chosenValues.map((value) => value.label),
      quantity: 1,
      emoji: product.emoji,
      deliveryEligible: product.deliveryEligible !== false,
      trackStock: stockTracked,
      stock,
      variantId
    });
  }

  return <article className="food-product-card">
    <div className="food-product-art" style={{ background: product.artBackground || "var(--food-soft)" }}>
      {product.image ? <Image src={product.image} alt={product.name} fill sizes="(max-width: 700px) 88vw, 28vw" className="food-product-image" /> : <span className="food-product-emoji" aria-hidden="true">{product.emoji || "🍽️"}</span>}
      <span className="food-product-category">{product.category}</span>
      {product.deliveryEligible === false && <span className="food-product-category food-product-pickup-only">Pickup only</span>}
    </div>
    <div className="food-product-content">
      <div className="food-product-heading"><h3>{product.name}</h3><strong>{currency} {unitPrice.toLocaleString()}</strong></div>
      <p>{product.description}</p>
      <small className="food-product-sku">SKU: {variant?.sku || product.sku || "Not assigned"}</small>
      {stockTracked && <small className="food-product-stock">{stock > 0 ? `${stock} available` : "Out of stock"}</small>}
      <label className="food-field-label" htmlFor={`size-${product.id}`}>Variant</label>
      <select id={`size-${product.id}`} value={variantId} onChange={(event) => setVariantId(event.target.value)} className="food-select">
        {variants.map((entry) => <option value={entry.id} key={entry.id} disabled={entry.enabled === false || ((entry.trackStock || typeof entry.stock === "number") && Number(entry.stock || 0) <= 0)}>{entry.label}{entry.price ? ` (+${currency} ${entry.price})` : ""}{(entry.trackStock || typeof entry.stock === "number") ? ` · ${entry.stock} in stock` : ""}</option>)}
      </select>
      {optionGroups.map((group) => {
        const chosen = selections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : "");
        const selectedIds = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []);
        return <div className="food-addons" key={group.id}><span className="food-field-label">{group.name}{group.required ? " *" : ""}</span>
          {group.selection === "single" ? <select className="food-select" value={selectedIds[0] || ""} onChange={(event) => setSelections((current) => ({ ...current, [group.id]: event.target.value }))}><option value="">Choose an option</option>{group.values.map((value) => <option value={value.id} key={value.id}>{value.label}{value.price ? ` (+${currency} ${value.price})` : ""}</option>)}</select> : <div className="food-addon-list">{group.values.map((value) => <label key={value.id}><input type="checkbox" checked={selectedIds.includes(value.id)} onChange={(event) => setSelections((current) => ({ ...current, [group.id]: event.target.checked ? [...selectedIds, value.id] : selectedIds.filter((id) => id !== value.id) }))}/><span>{value.label}</span><small>+{currency} {value.price}</small></label>)}</div>}
        </div>;
      })}
      {missingRequired && <small className="food-product-stock">Choose the required options to add this item.</small>}
      <button type="button" className="food-add-button" style={{ background: primary }} disabled={unavailable || missingRequired} onClick={add}>{unavailable ? "Out of stock" : "Add to order"} <span aria-hidden="true">＋</span></button>
    </div>
  </article>;
}
