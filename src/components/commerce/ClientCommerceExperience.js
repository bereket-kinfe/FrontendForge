"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import "./client-commerce.css";
import { addCommerceItem, changeCommerceQuantity, commerceCartTotals, filterCommerceProducts } from "@/lib/commerce-cart.mjs";
import { normalizeStorefrontProducts } from "@/lib/commerce-storefront.mjs";

function money(value, currency, locale = "en") {
  try { return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
  catch { return currency + " " + Number(value || 0).toLocaleString(); }
}

export default function ClientCommerceExperience({
  products = [], brand, contact, business = {}, integrations = {},
  currency = "ETB", locale = "en-ET", template = "ecommerce", orderProviderUrl = "", categorySlug = ""
}) {
  const storageKey = (brand?.slug || "client") + "-commerce-cart";
  const wishlistKey = (brand?.slug || "client") + "-wishlist";
  const databaseOrdering = integrations?.ordering?.provider === "FrontendForge Store Orders (Supabase)" && Boolean(business?.storeSlug);
  const [cart, setCart] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  const [cartReady, setCartReady] = useState(false);
  const [wishlistReady, setWishlistReady] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [catalog, setCatalog] = useState(products);
  const [storefront, setStorefront] = useState(null);
  const [loadingCatalog, setLoadingCatalog] = useState(databaseOrdering);

  useEffect(() => {
    try {
      setCart(JSON.parse(localStorage.getItem(storageKey) || "[]"));
      setWishlist(JSON.parse(localStorage.getItem(wishlistKey) || "[]"));
    } catch { setCart([]); setWishlist([]); }
    setCartReady(true);
    setWishlistReady(true);
  }, [storageKey, wishlistKey]);
  useEffect(() => { if (cartReady) localStorage.setItem(storageKey, JSON.stringify(cart)); }, [cart, storageKey, cartReady]);
  useEffect(() => { if (wishlistReady) localStorage.setItem(wishlistKey, JSON.stringify(wishlist)); }, [wishlist, wishlistKey, wishlistReady]);

  useEffect(() => {
    if (!databaseOrdering) {
      setCatalog(products);
      setStorefront(null);
      setLoadingCatalog(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoadingCatalog(true);
    setCatalog([]);
    fetch("/api/storefront/" + encodeURIComponent(business.storeSlug) + "/products", {
      signal: controller.signal, credentials: "same-origin", cache: "no-store"
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "The connected store catalog could not be loaded.");
      setCatalog(normalizeStorefrontProducts(data.products || []));
      setStorefront(data.store || null);
      setNotice("");
    }).catch((error) => {
      if (error.name !== "AbortError") {
        setCatalog([]);
        setNotice(error.message || "The connected store catalog could not be loaded.");
      }
    }).finally(() => { if (!controller.signal.aborted) setLoadingCatalog(false); });
    return () => controller.abort();
  }, [databaseOrdering, business.storeSlug, products]);

  const categories = useMemo(() => ["All", ...new Set(catalog.map((product) => product.category || "Featured"))], [catalog]);
  const filtered = useMemo(() => {
    const matches = filterCommerceProducts(catalog, category, query);
    return categorySlug ? matches.filter((product) => String(product.category || "Featured").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") === categorySlug) : matches;
  }, [catalog, category, query, categorySlug]);
  const totals = commerceCartTotals(cart);
  const currentCurrency = storefront?.currency || currency;
  const minimumOrderValue = Math.max(0, Number(storefront?.minimum_order_value ?? business.minimumOrderValue ?? 0));
  const freeDeliveryThreshold = Math.max(0, Number(storefront?.free_delivery_threshold ?? business.freeDeliveryThreshold ?? 0));
  const belowMinimum = totals.subtotal > 0 && minimumOrderValue > 0 && totals.subtotal < minimumOrderValue;
  const phone = String(contact?.whatsapp || contact?.phone || "").replace(/\D/g, "");

  function add(product) {
    const next = addCommerceItem(cart, product);
    if (next === cart) {
      setNotice("This item is unavailable or requires a variant or option selection.");
      return;
    }
    setCart(next);
    setNotice(product.name + " added to your bag.");
  }
  function change(id, amount) { setCart((current) => changeCommerceQuantity(current, id, amount)); }
  function toggleWish(id) { setWishlist((current) => current.includes(id) ? current.filter((value) => value !== id) : current.concat(id)); }

  const orderText = [
    "Hello " + (brand?.name || "") + ", I would like to place an order:",
    ...cart.map((item) => item.quantity + " × " + item.name + " — " + money(item.price * item.quantity, currentCurrency, locale)),
    "Estimated subtotal: " + money(totals.subtotal, currentCurrency, locale),
    "Please confirm availability and delivery details."
  ].join("\n");
  const checkoutHref = phone
    ? "https://wa.me/" + phone + "?text=" + encodeURIComponent(orderText)
    : "mailto:" + (contact?.email || "") + "?subject=" + encodeURIComponent("Order enquiry — " + (brand?.name || "Store")) + "&body=" + encodeURIComponent(orderText);

  return <div className="ff-commerce">
    <div className="ff-commerce-toolbar">
      <label className="ff-commerce-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={"Search " + (template === "grocery" ? "groceries" : "products")} aria-label="Search products"/></label>
      <div className="ff-commerce-bag-actions"><button className="ff-commerce-bag" type="button" onClick={() => document.getElementById("ff-cart")?.scrollIntoView({ behavior: "smooth" })}>Bag <span>{totals.count}</span></button><Link className="ff-commerce-full-cart" href="/cart">Full cart ↗</Link></div>
    </div>
    <div className="ff-commerce-categories" aria-label="Product categories">
      {categories.map((item) => <button type="button" key={item} className={category === item ? "active" : ""} onClick={() => setCategory(item)}>{item}</button>)}
    </div>
    {notice && <p className="ff-commerce-notice" role="status">{notice}</p>}
    {loadingCatalog && <p className="ff-commerce-empty" role="status">Loading the live store catalog…</p>}
    <div className="ff-commerce-grid">{filtered.map((product) => {
      const needsOptions = (product.sizes?.length || 0) > 1 || (product.options?.length || 0) > 0;
      const productPath = "/products/" + (product.slug || product.id);
      return <article className="ff-commerce-card" key={product.id}>
        <Link href={productPath} className="ff-commerce-image" aria-label={"View " + product.name}>
          {product.image ? <img src={product.image} alt={product.alt || product.name} loading="lazy"/> : <span>{product.emoji || "✦"}</span>}
          {product.label && <small>{product.label}</small>}
          {product.deliveryEligible === false && <small className="ff-commerce-pickup-only">Pickup only</small>}
        </Link>
        <button className={"ff-commerce-wish " + (wishlist.includes(product.id) ? "saved" : "")} type="button" onClick={() => toggleWish(product.id)} aria-label={(wishlist.includes(product.id) ? "Remove " : "Add ") + product.name + (wishlist.includes(product.id) ? " from" : " to") + " wishlist"}>{wishlist.includes(product.id) ? "♥" : "♡"}</button>
        <div className="ff-commerce-card-copy">
          <small>{product.category || "Featured"}</small><h3><Link href={productPath}>{product.name}</Link></h3><p>{product.description}</p>
          <div><strong>{money(product.price, currentCurrency, locale)}</strong>
            {needsOptions
              ? <Link href={productPath} className="ff-commerce-choose-options">Choose options ↗</Link>
              : <button type="button" disabled={product.inStock === false} onClick={() => add(product)}>{product.inStock === false ? "Out of stock" : "Add to bag +"}</button>}
          </div>
        </div>
      </article>;
    })}</div>
    {!loadingCatalog && !filtered.length && <p className="ff-commerce-empty">{databaseOrdering ? "No active products are available in the connected store." : "No products match your search. Try another category or keyword."}</p>}
    <section className="ff-commerce-cart" id="ff-cart">
      <div><small>YOUR SELECTION</small><h2>Your shopping bag</h2><p>Review your items before continuing to checkout.</p></div>
      {cart.length ? <div className="ff-commerce-cart-items">
        {cart.map((item) => <div className="ff-commerce-cart-row" key={item.id}>
          <span>{item.name}</span>
          <div><button type="button" onClick={() => change(item.id, -1)} aria-label={"Decrease " + item.name}>−</button><b>{item.quantity}</b><button type="button" disabled={item.trackStock && item.quantity >= item.stock} onClick={() => change(item.id, 1)} aria-label={"Increase " + item.name}>+</button></div>
          <strong>{money(item.price * item.quantity, currentCurrency, locale)}</strong>
        </div>)}
        <div className="ff-commerce-total"><span>Estimated subtotal</span><strong>{money(totals.subtotal, currentCurrency, locale)}</strong></div>
        {belowMinimum && <p className="ff-commerce-minimum-notice" role="status">The minimum order is {money(minimumOrderValue, currentCurrency, locale)}. Add {money(minimumOrderValue - totals.subtotal, currentCurrency, locale)} more to continue.</p>}
        {freeDeliveryThreshold > 0 && <p className="ff-commerce-delivery-note">{totals.subtotal >= freeDeliveryThreshold ? "Your basket meets the free-delivery threshold." : "Add " + money(freeDeliveryThreshold - totals.subtotal, currentCurrency, locale) + " to reach free delivery."}</p>}
        {!belowMinimum
          ? <><Link className="ff-commerce-checkout" href="/checkout">Review checkout ↗</Link>
              {!databaseOrdering && <a className="ff-commerce-checkout ff-commerce-external-checkout" href={orderProviderUrl || checkoutHref} target="_blank" rel="noreferrer">Send order enquiry ↗</a>}
            </>
          : <span className="ff-commerce-checkout is-disabled" aria-disabled="true">Minimum order not reached</span>}
        <small className="ff-commerce-disclaimer">{databaseOrdering
          ? "Checkout validates the current catalog, product selections and order rules on the server."
          : "Final stock, delivery charges and payment arrangements are confirmed by the business."}</small>
      </div> : <p className="ff-commerce-empty">Your bag is empty. Add something you love.</p>}
    </section>
  </div>;
}
