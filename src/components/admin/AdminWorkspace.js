"use client";
import { useEffect, useMemo, useState } from "react";

const money = (value, currency = "ETB") => new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value || 0));

function ProductCatalogEditor({ product, busy, onSave }) {
  const [variantsJson, setVariantsJson] = useState(JSON.stringify((product.product_variants || []).map((variant) => ({
    id: variant.variant_key, label: variant.label, sku: variant.sku,
    price: Number(variant.price), stock: variant.stock, enabled: variant.is_active !== false
  })), null, 2));
  const [optionsJson, setOptionsJson] = useState(JSON.stringify(product.option_groups || [], null, 2));
  const [deliveryEligible, setDeliveryEligible] = useState(product.delivery_eligible !== false);
  const [parseError, setParseError] = useState("");

  function saveCatalog() {
    try {
      const variants = JSON.parse(variantsJson);
      const option_groups = JSON.parse(optionsJson);
      if (!Array.isArray(variants) || !Array.isArray(option_groups)) throw new Error("Variants and option groups must both be JSON arrays.");
      if (variants.length < 1 || variants.length > 40) throw new Error("Provide between 1 and 40 variants.");
      if (option_groups.length > 12) throw new Error("A product can have up to 12 option groups.");
      setParseError("");
      onSave({ variants, option_groups, delivery_eligible: deliveryEligible });
    } catch (error) {
      setParseError(error.message || "Check the catalog JSON before saving.");
    }
  }

  return <details className="ff-admin-catalog-editor">
    <summary>Variants, SKUs & options</summary>
    <label>Variants JSON <textarea rows="7" spellCheck="false" value={variantsJson} onChange={(event) => setVariantsJson(event.target.value)}/><small>Each variant has id, label, SKU, full price, stock (null means untracked) and enabled.</small></label>
    <label>Option groups JSON <textarea rows="7" spellCheck="false" value={optionsJson} onChange={(event) => setOptionsJson(event.target.value)}/><small>Groups have id, name, selection ("single" or "multiple"), required and a values array with price additions.</small></label>
    <label className="ff-admin-check"><input type="checkbox" checked={deliveryEligible} onChange={(event) => setDeliveryEligible(event.target.checked)}/> Product is eligible for delivery</label>
    {parseError && <p role="alert" className="ff-admin-alert error">{parseError}</p>}
    <button type="button" className="secondary" onClick={saveCatalog} disabled={busy}>Save catalog settings</button>
  </details>;
}

function orderLineDescription(item) {
  const groups = item.selected_option_snapshot && typeof item.selected_option_snapshot === "object"
    ? Object.values(item.selected_option_snapshot) : [];
  const optionLabels = groups.flatMap((group) => Array.isArray(group?.values)
    ? group.values.map((value) => value?.label).filter(Boolean) : []);
  return [item.product_snapshot?.variant_label, ...optionLabels].filter(Boolean).join(" · ");
}

export default function AdminWorkspace() {
  const [credentials, setCredentials] = useState({ email: "", password: "" });
  const [storeSlug, setStoreSlug] = useState("");
  const [user, setUser] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [paymentReferences, setPaymentReferences] = useState({});
  const [tab, setTab] = useState("orders");
  const [draft, setDraft] = useState({ name: "", price: "", stock: "", category: "Featured", description: "" });
  const [storeProfile, setStoreProfile] = useState({ name: "", tagline: "", description: "", address: "", opening_hours: "", currency: "ETB", delivery_fee: 0, delivery_enabled: false, pickup_enabled: true, minimum_order_value: 0, free_delivery_threshold: 0, payment_methods: ["pay_at_pickup"], contact: { phone: "", whatsapp: "", email: "" }, theme: { primary: "#6454d9", secondary: "#eeeaff", background: "#ffffff", surface: "#f5f7fb", text: "#182337", accent: "#65c7b5" } });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const headers = useMemo(() => ({ "Content-Type": "application/json" }), []);
  useEffect(() => {
    let active = true;
    fetch("/api/admin/auth/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", credentials: "same-origin", cache: "no-store" })
      .then(async (response) => ({ response, data: await response.json().catch(() => ({})) }))
      .then(({ response, data }) => { if (active && response.ok && data.ok && data.user) setUser(data.user); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  async function api(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) }, credentials: "same-origin", cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }
  async function signIn(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const data = await api("/api/admin/auth/login", { method: "POST", body: JSON.stringify(credentials) });
      setUser(data.user); setNotice(`Signed in as ${data.user.email}. Now load your store.`);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function loadStore() {
    if (!storeSlug.trim()) { setError("Enter the store slug configured in Supabase."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const [productData, orderData, storeData] = await Promise.all([
        api(`/api/admin/products?storeSlug=${encodeURIComponent(storeSlug.trim())}`),
        api(`/api/admin/orders?storeSlug=${encodeURIComponent(storeSlug.trim())}`),
        api(`/api/admin/store?storeSlug=${encodeURIComponent(storeSlug.trim())}`)
      ]);
      setProducts(productData.products || []); setOrders(orderData.orders || []);
      if (storeData.store) setStoreProfile({ ...storeProfile, ...storeData.store, contact: { ...storeProfile.contact, ...(storeData.store.contact || {}) }, theme: { ...storeProfile.theme, ...(storeData.store.theme || {}) } });
      setNotice(`Loaded ${productData.products?.length || 0} products and ${orderData.orders?.length || 0} orders.`);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function addProduct(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await api("/api/admin/products", { method: "POST", body: JSON.stringify({ storeSlug, product: { ...draft, price: Number(draft.price), stock: draft.stock === "" ? null : Number(draft.stock) } }) });
      setDraft({ name: "", price: "", stock: "", category: "Featured", description: "" });
      await loadStore(); setNotice("Product added successfully.");
    } catch (err) { setError(err.message); setBusy(false); }
  }
  async function updateProduct(productId, updates) {
    setBusy(true); setError("");
    try { await api("/api/admin/products", { method: "PATCH", body: JSON.stringify({ storeSlug, productId, updates }) }); await loadStore(); setNotice("Product updated."); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  async function updateOrder(orderId, status) {
    setBusy(true); setError("");
    try { await api("/api/admin/orders", { method: "PATCH", body: JSON.stringify({ storeSlug, orderId, status }) }); await loadStore(); setNotice(`Order updated to ${status}.`); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  async function recordPayment(orderId) {
    setBusy(true); setError("");
    try {
      await api("/api/admin/orders", { method: "PATCH", body: JSON.stringify({
        storeSlug, orderId, action: "record-payment",
        reference: String(paymentReferences[orderId] || "").trim().slice(0, 100)
      }) });
      setPaymentReferences((current) => ({ ...current, [orderId]: "" }));
      await loadStore();
      setNotice("Payment was recorded. The order's fulfillment status remains under store-team control.");
    } catch (err) { setError(err.message); setBusy(false); }
  }
  async function saveStore(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const data = await api("/api/admin/store", { method: "PATCH", body: JSON.stringify({ storeSlug, updates: storeProfile }) });
      if (data.store) setStoreProfile((current) => ({ ...current, ...data.store, contact: { ...current.contact, ...(data.store.contact || {}) }, theme: { ...current.theme, ...(data.store.theme || {}) } }));
      setNotice("Store profile and branding saved.");
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function signOut() {
    setBusy(true);
    try { await api("/api/admin/auth/logout", { method: "POST", body: "{}" }); setUser(null); setProducts([]); setOrders([]); setNotice("Signed out."); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <main className="ff-admin-shell">
    <header className="ff-admin-header"><a href="/" className="ff-admin-brand">FrontendForge <span>STORE ADMIN</span></a><a href="/" className="ff-admin-back">View storefront ↗</a></header>
    <section className="ff-admin-intro"><span className="ff-admin-eyebrow">STORE OPERATIONS</span><h1>Manage your store.</h1><p>Sign in with a Supabase Auth account that has membership in the selected store. Review orders, reconcile offline payments and manage fulfillment.</p></section>
    {error && <p role="alert" className="ff-admin-alert error">{error}</p>}{notice && <p role="status" className="ff-admin-alert success">{notice}</p>}
    {!user ? <form className="ff-admin-card ff-admin-login" onSubmit={signIn}>
      <h2>Store team sign in</h2>
      <label>Email<input type="email" autoComplete="username" required value={credentials.email} onChange={(e) => setCredentials({ ...credentials, email: e.target.value })}/></label>
      <label>Password<input type="password" autoComplete="current-password" required value={credentials.password} onChange={(e) => setCredentials({ ...credentials, password: e.target.value })}/></label>
      <button disabled={busy}>{busy ? "Signing in…" : "Sign in securely"}</button>
      <small>Requires configured Supabase Auth and an existing store membership.</small>
    </form> : <>
      <section className="ff-admin-card ff-admin-storebar"><div><span className="ff-admin-muted">SIGNED IN</span><strong>{user.email}</strong></div><label>Store slug<input value={storeSlug} onChange={(e) => setStoreSlug(e.target.value)} placeholder="your-store-slug"/></label><button onClick={loadStore} disabled={busy}>{busy ? "Loading…" : "Load store"}</button><button className="secondary" onClick={signOut} disabled={busy}>Sign out</button></section>
      <section className="ff-admin-stats"><article><span>Products</span><strong>{products.length}</strong></article><article><span>Orders</span><strong>{orders.length}</strong></article><article><span>Pending</span><strong>{orders.filter((order) => order.status === "pending").length}</strong></article></section>
      <nav className="ff-admin-tabs" aria-label="Admin sections"><button className={tab === "orders" ? "active" : ""} onClick={() => setTab("orders")}>Orders</button><button className={tab === "products" ? "active" : ""} onClick={() => setTab("products")}>Products & stock</button><button className={tab === "settings" ? "active" : ""} onClick={() => setTab("settings")}>Store profile</button></nav>
      {tab === "settings" ? <form className="ff-admin-card ff-admin-settings" onSubmit={saveStore}>
        <h2>Store profile & branding</h2>
        <div className="ff-admin-form-grid"><label>Business name<input value={storeProfile.name || ""} onChange={(e) => setStoreProfile({ ...storeProfile, name: e.target.value })} required minLength="2"/></label><label>Tagline<input value={storeProfile.tagline || ""} onChange={(e) => setStoreProfile({ ...storeProfile, tagline: e.target.value })}/></label><label>Address<input value={storeProfile.address || ""} onChange={(e) => setStoreProfile({ ...storeProfile, address: e.target.value })}/></label><label>Opening hours<input value={storeProfile.opening_hours || ""} onChange={(e) => setStoreProfile({ ...storeProfile, opening_hours: e.target.value })}/></label><label>Email<input type="email" value={storeProfile.contact?.email || ""} onChange={(e) => setStoreProfile({ ...storeProfile, contact: { ...storeProfile.contact, email: e.target.value } })}/></label><label>Phone<input value={storeProfile.contact?.phone || ""} onChange={(e) => setStoreProfile({ ...storeProfile, contact: { ...storeProfile.contact, phone: e.target.value } })}/></label><label>WhatsApp<input value={storeProfile.contact?.whatsapp || ""} onChange={(e) => setStoreProfile({ ...storeProfile, contact: { ...storeProfile.contact, whatsapp: e.target.value } })}/></label><label>Currency<input maxLength="3" value={storeProfile.currency || "ETB"} onChange={(e) => setStoreProfile({ ...storeProfile, currency: e.target.value.toUpperCase() })}/></label><label>Delivery fee<input type="number" min="0" step="0.01" value={storeProfile.delivery_fee ?? 0} onChange={(e) => setStoreProfile({ ...storeProfile, delivery_fee: Number(e.target.value) })}/></label><label>Minimum order value<input type="number" min="0" step="0.01" value={storeProfile.minimum_order_value ?? 0} onChange={(e) => setStoreProfile({ ...storeProfile, minimum_order_value: Number(e.target.value) })}/></label><label>Free delivery from<input type="number" min="0" step="0.01" value={storeProfile.free_delivery_threshold ?? 0} onChange={(e) => setStoreProfile({ ...storeProfile, free_delivery_threshold: Number(e.target.value) })}/></label></div>
        <label>Business description<textarea rows="3" value={storeProfile.description || ""} onChange={(e) => setStoreProfile({ ...storeProfile, description: e.target.value })}/></label>
        <label className="ff-admin-check"><input type="checkbox" checked={Boolean(storeProfile.delivery_enabled)} onChange={(e) => setStoreProfile({ ...storeProfile, delivery_enabled: e.target.checked })}/> Enable delivery</label><label className="ff-admin-check"><input type="checkbox" checked={storeProfile.pickup_enabled !== false} onChange={(e) => setStoreProfile({ ...storeProfile, pickup_enabled: e.target.checked })}/> Enable pickup</label>
        <h3>Accepted payment methods</h3>
        <p>Chapa uses the hosted payment page. The methods displayed there depend on the merchant's Chapa account configuration.</p>
        {[
          ["chapa", "Chapa online checkout"],
          ["pay_at_pickup", "Pay at pickup"],
          ["cash_on_delivery", "Cash on delivery"],
          ["bank_transfer", "Bank transfer (staff verifies receipt)"]
        ].map(([method, label]) => <label className="ff-admin-check" key={method}>
          <input type="checkbox" checked={(storeProfile.payment_methods || ["pay_at_pickup"]).includes(method)}
            onChange={(event) => setStoreProfile((current) => {
              const selected = current.payment_methods || ["pay_at_pickup"];
              const next = event.target.checked ? [...selected, method] : selected.filter((item) => item !== method);
              return { ...current, payment_methods: next.length ? next : selected };
            })}/>
          {label}
        </label>)}
        <h3>Brand colors</h3><div className="ff-admin-colors">{["primary", "secondary", "background", "surface", "text", "accent"].map((key) => <label key={key}>{key}<input type="color" value={storeProfile.theme?.[key] || "#ffffff"} onChange={(e) => setStoreProfile({ ...storeProfile, theme: { ...storeProfile.theme, [key]: e.target.value } })}/></label>)}</div>
        <button disabled={busy}>Save store profile</button>
      </form> : tab === "products" ? <section className="ff-admin-workspace">
        <form className="ff-admin-card ff-admin-product-form" onSubmit={addProduct}><h2>Add a product</h2><div className="ff-admin-form-grid"><label>Name<input required minLength={2} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}/></label><label>Price<input required type="number" min="0" step="0.01" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })}/></label><label>Stock <input type="number" min="0" step="1" value={draft.stock} onChange={(e) => setDraft({ ...draft, stock: e.target.value })} placeholder="Blank = not tracked"/></label><label>Category<input value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}/></label></div><label>Description<textarea rows="2" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })}/></label><button disabled={busy}>Add product</button></form>
        <div className="ff-admin-list">{products.map((product) => <article className="ff-admin-card ff-admin-product-row" key={product.id + ":" + (product.updated_at || "")}><div><strong>{product.name}</strong><small>{product.category} · {money(product.price)}</small><small>{product.stock === null ? "Stock not tracked" : `${product.stock} in stock`}</small></div><div className="ff-admin-row-actions"><button className="secondary" onClick={() => updateProduct(product.id, { is_active: !product.is_active })} disabled={busy}>{product.is_active ? "Hide" : "Publish"}</button><label className="ff-admin-stock">Price<input type="number" min="0" step="0.01" value={product.price} onChange={(e) => setProducts((all) => all.map((item) => item.id === product.id ? { ...item, price: Number(e.target.value) } : item))} onBlur={(e) => updateProduct(product.id, { price: Number(e.target.value) })}/></label><label className="ff-admin-stock">Stock<input type="number" min="0" value={product.stock ?? ""} placeholder="∞" onChange={(e) => setProducts((all) => all.map((item) => item.id === product.id ? { ...item, stock: e.target.value === "" ? null : Number(e.target.value) } : item))} onBlur={(e) => updateProduct(product.id, { stock: e.target.value === "" ? null : Number(e.target.value) })}/></label></div><ProductCatalogEditor product={product} busy={busy} onSave={(updates) => updateProduct(product.id, updates)}/></article>)}</div>
      </section> : <section className="ff-admin-list">{orders.length === 0 && <div className="ff-admin-card ff-admin-empty">No orders yet. Customer orders submitted through the configured storefront API will appear here.</div>}{orders.map((order) => <article className="ff-admin-card ff-admin-order" key={order.id}><div className="ff-admin-order-head"><div><strong>#{order.order_number}</strong><span>{new Date(order.created_at).toLocaleString()}</span></div><b className={`status-${order.status}`}>{order.status}</b></div><p><strong>{order.customer_name}</strong> · {order.customer_phone}</p><p>{order.fulfillment === "delivery" ? order.delivery_address : "Pickup"}</p>
        <p><strong>Payment:</strong> {String(order.payment_method || "pay_at_pickup").replaceAll("_", " ")} · <b className={`status-${order.payment_status || "unpaid"}`}>{order.payment_status || "unpaid"}</b></p>
        {order.store_payments?.find((item) => item.provider === "chapa" && item.status === "paid")?.payment_method && <p><small>Chapa payment method: {order.store_payments.find((item) => item.provider === "chapa" && item.status === "paid").payment_method}</small></p>}
        {order.payment_reference && <p><small>Payment reference: {order.payment_reference}</small></p>}
        {order.store_payments?.find((payment) => payment.provider === "manual")?.provider_payload?.staff_reference && <p><small>Staff receipt / transfer reference: {order.store_payments.find((payment) => payment.provider === "manual").provider_payload.staff_reference}</small></p>}
        {order.fulfillment_issue && <p role="alert" className="ff-admin-alert error">{order.fulfillment_issue}</p>}<ul>{(order.order_items || []).map((item) => <li key={item.id}>{item.quantity} × {item.product_snapshot?.name || "Product"}{orderLineDescription(item) ? ` (${orderLineDescription(item)})` : ""} — {money(item.line_total, order.currency)}</li>)}</ul><div className="ff-admin-order-foot"><strong>Total: {money(order.total, order.currency)}</strong><div>
        {order.payment_status !== "paid" && order.payment_status !== "refunded" && order.status !== "cancelled" && order.payment_method !== "chapa" && <><label className="ff-admin-payment-reference">Receipt / transfer reference <input maxLength={100} value={paymentReferences[order.id] || ""} onChange={(event) => setPaymentReferences((current) => ({ ...current, [order.id]: event.target.value }))} placeholder="Optional reference"/></label><button className="secondary" onClick={() => recordPayment(order.id)} disabled={busy}>Mark payment received</button></>}{order.status === "pending" && (order.payment_method !== "chapa" && order.payment_method !== "bank_transfer" || order.payment_status === "paid") && <button onClick={() => updateOrder(order.id, "confirmed")} disabled={busy}>Confirm</button>}{order.status === "pending" && (order.payment_method === "chapa" || order.payment_method === "bank_transfer") && order.payment_status !== "paid" && <small>Payment must be verified before confirmation.</small>}{order.status === "confirmed" && <button onClick={() => updateOrder(order.id, "preparing")} disabled={busy}>Start preparing</button>}{order.status === "preparing" && <button onClick={() => updateOrder(order.id, "ready")} disabled={busy}>Mark ready</button>}{order.status === "ready" && order.payment_status === "paid" && <button onClick={() => updateOrder(order.id, "completed")} disabled={busy}>Complete</button>}{order.status === "ready" && order.payment_status !== "paid" && <small>Record payment before completing this order.</small>}{!['completed','cancelled'].includes(order.status) && order.payment_status !== "paid" && order.payment_status !== "pending" && <button className="danger" onClick={() => updateOrder(order.id, "cancelled")} disabled={busy}>Cancel</button>}{order.payment_status === "pending" && <small>Verify or expire the online payment before cancellation.</small>}{order.payment_status === "paid" && !['completed','cancelled'].includes(order.status) && <small>Refund or reverse the payment with the provider before cancellation.</small>}</div></div></article>)}</section>}
    </>}
    <footer className="ff-admin-footer">FrontendForge Store Admin · Server-side authorization required · Payment changes are recorded with an audit reference</footer>
  </main>;
}
