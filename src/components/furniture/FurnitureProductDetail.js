"use client";
import "./furniture.css";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  FURNITURE_ADMIN_KEY, FURNITURE_CART_KEY, addFurnitureCartItem,
  createFurnitureCartLine, formatFurnitureMoney
} from "@/lib/furniture-store.mjs";

export default function FurnitureProductDetail({ product, currency = "ETB", locale = "en-ET", brandName = "Furniture", cartStorageKey = FURNITURE_CART_KEY, wishlistStorageKey, adminStorageKey = FURNITURE_ADMIN_KEY, checkoutPath = "/templates/furniture/checkout", productBasePath = "/templates/furniture" }) {
  const [image, setImage] = useState(product.gallery?.[0] || product.image);
  const [material, setMaterial] = useState(product.materials?.[0] || "Standard");
  const [color, setColor] = useState(product.colors?.[0] || "Standard");
  const [size, setSize] = useState(product.sizes?.[0] || "Standard");
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const [stock, setStock] = useState(product.stock ?? 0);
  const [optionSelections, setOptionSelections] = useState({});
  const [price, setPrice] = useState(product.price);
  const selectedVariant = product.variants?.find((variant) => variant.label === size) || product.variants?.[0];
  const stockTracked = typeof selectedVariant?.stock === "number";
  const selectedStock = stockTracked ? Number(selectedVariant.stock || 0) : stock;
  const optionGroups = Array.isArray(product.options) ? product.options : [];
  const selectedOptionValues = optionGroups.flatMap((group) => {
    const chosen = optionSelections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : "");
    const ids = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []);
    return group.values.filter((value) => ids.includes(value.id)).map((value) => ({ ...value, groupId: group.id }));
  });
  const missingRequiredOption = optionGroups.some((group) => group.required && !selectedOptionValues.some((value) => value.groupId === group.id));
  const selectedPrice = Math.max(0, price + Number(product.sizePriceAdjustments?.[size] || 0) + selectedOptionValues.reduce((sum, value) => sum + Number(value.price || 0), 0));
  const canAdd = product.inStock !== false && selectedVariant?.enabled !== false && (stockTracked ? selectedStock >= qty : stock > 0) && !missingRequiredOption;
  const money = (value) => formatFurnitureMoney(value, currency, locale);

  useEffect(() => {
    try {
      const overrides = JSON.parse(localStorage.getItem(adminStorageKey) || "{}");
      const override = overrides?.[product.id] || {};
      setStock(Number.isFinite(Number(override.stock)) ? Math.max(0, Number(override.stock)) : (product.stock ?? 0));
      setPrice(Number.isFinite(Number(override.price)) ? Math.max(0, Number(override.price)) : product.price);
    } catch {
      setStock(product.stock ?? 0);
      setPrice(product.price);
    }
  }, [product, adminStorageKey]);

  const gallery = useMemo(() => product.gallery?.length ? product.gallery : [product.image], [product]);
  const collectionHref = productBasePath ? `${productBasePath}/shop` : "/shop";
  const homeHref = productBasePath || "/";

  function add() {
    if (!canAdd) return;
    let current = [];
    try { current = JSON.parse(localStorage.getItem(cartStorageKey) || "[]"); } catch { current = []; }
    current = Array.isArray(current) ? current : [];
    const item = createFurnitureCartLine({ ...product, price }, {
      material, color, size, quantity: qty, price: selectedPrice,
      sku: selectedVariant?.sku || product.sku,
      variantId: selectedVariant?.id,
      trackStock: stockTracked,
      stock: selectedStock,
      optionLabels: selectedOptionValues.map((value) => value.label)
    });
    const existing = current.find((entry) => (entry.key || entry.id) === (item.key || item.id));
    if (stockTracked && Number(existing?.quantity || 0) + qty > selectedStock) { setAdded(false); return; }
    const nextCart = addFurnitureCartItem(current, item);
    localStorage.setItem(cartStorageKey, JSON.stringify(nextCart));
    setAdded(true);
  }

  return <main className="furniture-detail-page">
    <header className="furniture-detail-site-header"><Link href={homeHref} className="furniture-detail-site-brand">{brandName}</Link><nav><Link href="/">Home</Link><Link href="/shop">Shop</Link><Link href="/collections">Collections</Link><Link href="/about">About</Link><Link href="/contact">Contact</Link></nav><Link href={checkoutPath}>Enquiry bag ↗</Link></header>
    <div className="furniture-detail-breadcrumb"><Link href={homeHref}>Home</Link> / <Link href={collectionHref}>Shop</Link> / {product.name}</div>
    <div className="furniture-detail-grid">
      <div className="furniture-detail-gallery">
        <div className="furniture-detail-main-image"><Image src={image} alt={`${product.name} product view`} fill priority sizes="(max-width:800px) 100vw, 55vw"/></div>
        <div className="furniture-detail-thumbs">{gallery.map((src) => <button type="button" key={src} className={image === src ? "selected" : ""} onClick={() => setImage(src)} aria-label={`View ${product.name} image`} aria-pressed={image === src}><Image src={src} alt="" fill sizes="100px"/></button>)}</div>
      </div>
      <div className="furniture-detail-info">
        <span className="furniture-kicker">{product.category} · {product.label}</span>
        <h1>{product.name}</h1>
        <strong className="furniture-detail-price">{money(selectedPrice)}</strong>
        <p>{product.description}</p><small className="furniture-detail-sku">SKU: {selectedVariant?.sku || product.sku || "Not assigned"}</small>{stockTracked && <p className="furniture-stock-note">{selectedStock > 0 ? String(selectedStock) + " available for this variant" : "This variant is sold out."}</p>}{product.deliveryEligible === false && <p className="furniture-stock-note">Pickup only · Not eligible for delivery</p>}
        <div className="furniture-option"><label htmlFor="material">Upholstery / material</label><select id="material" value={material} onChange={(event) => setMaterial(event.target.value)}>{(product.materials || ["Standard"]).map((value) => <option key={value}>{value}</option>)}</select></div>
        <div className="furniture-option"><label htmlFor="color">Finish / color</label><select id="color" value={color} onChange={(event) => setColor(event.target.value)}>{(product.colors || ["Standard"]).map((value) => <option key={value}>{value}</option>)}</select></div>
        <div className="furniture-option"><label htmlFor="size">Variant / size</label><select id="size" value={size} onChange={(event) => setSize(event.target.value)}>{(product.sizes || ["Standard"]).map((value) => { const variant = product.variants?.find((entry) => entry.label === value); const unavailable = variant?.enabled === false || (typeof variant?.stock === "number" && variant.stock <= 0); return <option key={value} value={value} disabled={unavailable}>{value}{typeof variant?.stock === "number" ? " · " + variant.stock + " in stock" : ""}</option>; })}</select></div>
        {optionGroups.map((group) => { const chosen = optionSelections[group.id] ?? (group.selection === "single" && group.required ? group.values[0]?.id : ""); const selectedIds = group.selection === "single" ? [chosen].filter(Boolean) : (Array.isArray(chosen) ? chosen : []); return <div className="furniture-option" key={group.id}><label>{group.name}{group.required ? " *" : ""}</label>{group.selection === "single" ? <select value={selectedIds[0] || ""} onChange={(event) => setOptionSelections((current) => ({ ...current, [group.id]: event.target.value }))}><option value="">Choose an option</option>{group.values.map((value) => <option key={value.id} value={value.id}>{value.label}{value.price ? " (+" + money(value.price) + ")" : ""}</option>)}</select> : group.values.map((value) => <label key={value.id}><input type="checkbox" checked={selectedIds.includes(value.id)} onChange={(event) => setOptionSelections((current) => ({ ...current, [group.id]: event.target.checked ? [...selectedIds, value.id] : selectedIds.filter((id) => id !== value.id) }))}/>{value.label}{value.price ? " (+" + money(value.price) + ")" : ""}</label>)}</div>; })}
        <div className="furniture-quantity"><label htmlFor="qty">Quantity</label><div><button type="button" onClick={() => setQty((value) => Math.max(1, value - 1))} aria-label="Decrease quantity">−</button><input id="qty" type="number" min="1" max="20" value={qty} onChange={(event) => setQty(Math.max(1, Math.min(20, Number(event.target.value) || 1)))}/><button type="button" disabled={stockTracked && qty >= selectedStock} onClick={() => setQty((value) => Math.min(stockTracked ? selectedStock : 20, value + 1))} aria-label="Increase quantity">＋</button></div></div>
        {!stockTracked && (stock > 0 ? <p className="furniture-stock-note">Availability to be confirmed by the showroom.</p> : <p className="furniture-stock-note">Currently unavailable — contact the showroom.</p>)}{missingRequiredOption && <p className="furniture-stock-note">Choose the required product options before adding.</p>}
        <button className="furniture-button dark furniture-detail-add" type="button" onClick={add} disabled={!canAdd}>{!canAdd ? (stockTracked && selectedStock <= 0 ? "Out of stock" : "Complete required options") : "Add to enquiry bag · " + money(selectedPrice * qty)}</button>
        {added && <p className="furniture-added-message" role="status">Added to your bag. <Link href={checkoutPath}>Continue to enquiry ↗</Link></p>}
        <div className="furniture-specs"><h3>Details & dimensions</h3><p>{product.dimensions}</p><p>Materials and finish are selected above. Please confirm final specifications and lead time with the showroom.</p></div>
        <Link className="furniture-text-link" href={collectionHref}>← Back to collection</Link>
      </div>
    </div>
  </main>;
}
