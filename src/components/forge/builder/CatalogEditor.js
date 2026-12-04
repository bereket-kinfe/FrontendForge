"use client";
import { useState } from "react";
import { createEmptyCatalogProduct } from "@/lib/forge/catalog-model.mjs";

function Field({ label, value, onChange, type = "text", placeholder = "", step, min }) {
  return <label className="forge-catalog-field"><span>{label}</span><input type={type} value={value ?? ""} onChange={(event) => onChange(type === "number" ? (event.target.value === "" ? "" : Number(event.target.value)) : event.target.value)} placeholder={placeholder} step={step} min={min}/></label>;
}

function OptionGroupEditor({ group, onChange, onRemove }) {
  const values = Array.isArray(group.values) ? group.values : [];
  const updateValue = (index, patch) => onChange({ ...group, values: values.map((value, i) => i === index ? { ...value, ...patch } : value) });
  return <section className="forge-catalog-option-group">
    <div className="forge-catalog-subhead"><strong>Product option group</strong><button type="button" onClick={onRemove}>Remove group</button></div>
    <div className="forge-catalog-field-grid">
      <Field label="Option name" value={group.name} onChange={(name) => onChange({ ...group, name })} placeholder="e.g. Add-ons, Finish, Gift wrap"/>
      <label className="forge-catalog-field"><span>Customer selection</span><select value={group.selection || "multiple"} onChange={(event) => onChange({ ...group, selection: event.target.value })}><option value="single">Choose one</option><option value="multiple">Choose multiple</option></select></label>
    </div>
    <label className="forge-catalog-check"><input type="checkbox" checked={Boolean(group.required)} onChange={(event) => onChange({ ...group, required: event.target.checked })}/> Customer must select an option</label>
    <div className="forge-catalog-values">{values.map((value, index) => <div className="forge-catalog-value-row" key={value.id || index}>
      <Field label={`Choice ${index + 1}`} value={value.label} onChange={(label) => updateValue(index, { label })} placeholder="e.g. Gift box"/>
      <Field label="Price adjustment" type="number" min="0" step="0.01" value={value.price} onChange={(price) => updateValue(index, { price })}/>
      <button type="button" aria-label={`Remove choice ${index + 1}`} onClick={() => onChange({ ...group, values: values.filter((_, i) => i !== index) })}>×</button>
    </div>)}</div>
    <button type="button" className="forge-catalog-text-button" onClick={() => onChange({ ...group, values: [...values, { id: `choice-${values.length + 1}-${Date.now()}`, label: "", price: 0 }] })}>+ Add choice</button>
  </section>;
}

export default function CatalogEditor({ products = [], onChange, currency = "ETB", business, onBusinessChange }) {
  const [expandedId, setExpandedId] = useState(products[0]?.id || "");
  const updateProduct = (index, patch) => onChange(products.map((product, i) => i === index ? { ...product, ...patch } : product));
  const updateVariant = (productIndex, variantIndex, patch) => {
    const product = products[productIndex];
    updateProduct(productIndex, { variants: product.variants.map((variant, i) => i === variantIndex ? { ...variant, ...patch } : variant) });
  };
  const addProduct = () => {
    const product = createEmptyCatalogProduct(products.length);
    product.id = `new-product-${Date.now()}`;
    setExpandedId(product.id);
    onChange([...products, product]);
  };
  const addVariant = (productIndex) => {
    const product = products[productIndex];
    const nextNumber = product.variants.length + 1;
    updateProduct(productIndex, { variants: [...product.variants, { id: `variant-${nextNumber}-${Date.now()}`, label: "", sku: `${product.sku || "ITEM"}-VAR${String(nextNumber).padStart(2, "0")}`, price: Number(product.price || 0), stock: null, enabled: true }] });
  };
  const addOptionGroup = (productIndex) => {
    const product = products[productIndex];
    updateProduct(productIndex, { options: [...(product.options || []), { id: `options-${Date.now()}`, name: "", selection: "multiple", required: false, values: [{ id: `choice-${Date.now()}`, label: "", price: 0 }] }] });
  };

  return <section className="forge-catalog-editor" aria-label="Structured product catalog editor">
    <header className="forge-catalog-header"><div><span className="forge-v3-eyebrow">STRUCTURED CATALOG</span><h4>Products, variants & stock</h4><p>Add products one at a time. Give every product and variant its own SKU, set stock per variant, and configure customer choices.</p></div><button type="button" className="forge-catalog-add" disabled={products.length >= 60} onClick={addProduct}>+ Add product</button></header>
    <div className="forge-catalog-summary"><strong>{products.length} / 60 products</strong><span>Blank stock = not tracked · 0 stock = sold out · Prices are in {currency}</span></div>
    {products.length === 0 && <div className="forge-catalog-empty"><strong>Your catalog is empty.</strong><p>Add a product to start building the client catalog.</p><button type="button" onClick={addProduct}>Add first product</button></div>}
    <div className="forge-catalog-products">{products.map((product, index) => {
      const expanded = expandedId === product.id;
      const variants = Array.isArray(product.variants) ? product.variants : [];
      const groups = Array.isArray(product.options) ? product.options : [];
      return <article className={`forge-catalog-product ${expanded ? "is-expanded" : ""}`} key={product.id || index}>
        <button type="button" className="forge-catalog-product-toggle" onClick={() => setExpandedId(expanded ? "" : product.id)} aria-expanded={expanded}>
          <span><strong>{product.name || `Untitled product ${index + 1}`}</strong><small>{product.sku || "SKU not set"} · {product.category || "Uncategorized"}</small></span><b>{currency} {Number(product.price || 0).toLocaleString()} · {variants.length} variant{variants.length === 1 ? "" : "s"}</b><i>{expanded ? "−" : "+"}</i>
        </button>
        {expanded && <div className="forge-catalog-product-body">
          <div className="forge-catalog-field-grid">
            <Field label="Product name *" value={product.name} onChange={(name) => updateProduct(index, { name })} placeholder="e.g. Classic Cotton Shirt"/>
            <Field label="Product SKU *" value={product.sku} onChange={(sku) => updateProduct(index, { sku: sku.toUpperCase() })} placeholder="e.g. SHIRT-001"/>
            <Field label="Category" value={product.category} onChange={(category) => updateProduct(index, { category })} placeholder="e.g. Clothing"/>
            <Field label={`Base price (${currency}) *`} type="number" min="0" step="0.01" value={product.price} onChange={(price) => updateProduct(index, { price, variants: product.variants.map((variant) => variant.price === product.price ? { ...variant, price } : variant) })}/>
            <label className="forge-catalog-field wide"><span>Description</span><textarea rows="2" value={product.description || ""} onChange={(event) => updateProduct(index, { description: event.target.value })} placeholder="Describe this product"/></label>
            <Field label="Product image path / URL" value={product.image} onChange={(image) => updateProduct(index, { image })} placeholder="/images/product.webp or https://…"/>
          </div>
          <label className="forge-catalog-check"><input type="checkbox" checked={product.deliveryEligible !== false} onChange={(event) => updateProduct(index, { deliveryEligible: event.target.checked })}/> Eligible for delivery (untick for pickup-only items)</label>
          <div className="forge-catalog-section">
            <div className="forge-catalog-subhead"><div><strong>Variants & inventory</strong><small>Each variant has its own SKU, selling price and stock quantity.</small></div><button type="button" onClick={() => addVariant(index)}>+ Add variant</button></div>
            <div className="forge-catalog-variant-list">{variants.map((variant, variantIndex) => <div className="forge-catalog-variant-row" key={variant.id || variantIndex}>
              <Field label="Variant label" value={variant.label} onChange={(label) => updateVariant(index, variantIndex, { label })} placeholder="e.g. Black / Medium"/>
              <Field label="Variant SKU" value={variant.sku} onChange={(sku) => updateVariant(index, variantIndex, { sku: sku.toUpperCase() })} placeholder="Unique variant SKU"/>
              <Field label={`Price (${currency})`} type="number" min="0" step="0.01" value={variant.price} onChange={(price) => updateVariant(index, variantIndex, { price })}/>
              <Field label="Stock quantity" type="number" min="0" step="1" value={variant.stock === null || variant.stock === undefined ? "" : variant.stock} onChange={(stock) => updateVariant(index, variantIndex, { stock: stock === "" ? null : Math.max(0, Math.floor(stock)) })} placeholder="Blank = untracked"/>
              <label className="forge-catalog-check"><input type="checkbox" checked={variant.enabled !== false} onChange={(event) => updateVariant(index, variantIndex, { enabled: event.target.checked })}/> Active</label>
              <button type="button" className="forge-catalog-remove" disabled={variants.length <= 1} onClick={() => updateProduct(index, { variants: variants.filter((_, i) => i !== variantIndex) })}>Remove variant</button>
            </div>)}</div>
          </div>
          <div className="forge-catalog-section">
            <div className="forge-catalog-subhead"><div><strong>Product options</strong><small>Examples: add-ons, material choice, gift wrapping or custom engraving.</small></div><button type="button" onClick={() => addOptionGroup(index)}>+ Add option group</button></div>
            {groups.map((group, groupIndex) => <OptionGroupEditor key={group.id || groupIndex} group={group} onChange={(next) => updateProduct(index, { options: groups.map((item, i) => i === groupIndex ? next : item) })} onRemove={() => updateProduct(index, { options: groups.filter((_, i) => i !== groupIndex) })}/>)}
            {!groups.length && <p className="forge-catalog-hint">No optional choices configured for this product.</p>}
          </div>
          <div className="forge-catalog-product-actions"><small>Product ID: {product.id}</small><button type="button" onClick={() => { setExpandedId(products[index + 1]?.id || products[index - 1]?.id || ""); onChange(products.filter((_, i) => i !== index)); }}>Delete product</button></div>
        </div>}
      </article>;
    })}</div>
    <section className="forge-catalog-business">
      <div className="forge-catalog-subhead"><div><strong>Delivery & order rules</strong><small>These values are saved in the generated client configuration.</small></div></div>
      <div className="forge-catalog-field-grid">
        <Field label={`Delivery fee (${currency})`} type="number" min="0" step="0.01" value={business?.deliveryFee ?? 0} onChange={(deliveryFee) => onBusinessChange("deliveryFee", deliveryFee)}/>
        <Field label={`Minimum order value (${currency})`} type="number" min="0" step="0.01" value={business?.minimumOrderValue ?? 0} onChange={(minimumOrderValue) => onBusinessChange("minimumOrderValue", minimumOrderValue)}/>
        <Field label={`Free delivery from (${currency})`} type="number" min="0" step="0.01" value={business?.freeDeliveryThreshold ?? 0} onChange={(freeDeliveryThreshold) => onBusinessChange("freeDeliveryThreshold", freeDeliveryThreshold)}/>
      </div>
      <p className="forge-catalog-hint">Set a value to 0 to disable that rule. Product delivery eligibility is controlled separately above.</p>
    </section>
  </section>;
}
