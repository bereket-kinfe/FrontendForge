"use client";
import "./order-payment.css";
import { useEffect, useState } from "react";
import Link from "next/link";

function money(value, currency = "ETB") {
  try { return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value || 0)); }
  catch { return currency + " " + Number(value || 0).toFixed(2); }
}

export default function ClientOrderTracking({ config }) {
  const [orderNumber, setOrderNumber] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function loadOrder(number = orderNumber, code = trackingCode) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/order-status", {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "same-origin", cache: "no-store",
        body: JSON.stringify({ order_number: number, tracking_code: code })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Order details could not be loaded.");
      setOrder(data.order);
      setOrderNumber(data.order.order_number);
      setNotice("Order status updated.");
    } catch (err) { setOrder(null); setError(err.message || "Order details could not be loaded."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("frontendforge:last-order:" + config.slug) || "null");
      if (saved?.order_number && saved?.tracking_code) {
        setOrderNumber(saved.order_number);
        setTrackingCode(saved.tracking_code);
        loadOrder(saved.order_number, saved.tracking_code);
      }
    } catch {}
  }, [config.slug]);

  async function initializePayment() {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/payments/chapa/initialize", {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "same-origin", cache: "no-store",
        body: JSON.stringify({ order_number: orderNumber, tracking_code: trackingCode })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !data.checkout_url) throw new Error(data.error || "Chapa payment could not be started.");
      window.location.assign(data.checkout_url);
    } catch (err) { setError(err.message || "Online payment could not be started."); }
    finally { setBusy(false); }
  }

  async function verifyPayment() {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/payments/chapa/verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "same-origin", cache: "no-store",
        body: JSON.stringify({ order_number: orderNumber, tracking_code: trackingCode })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Payment verification could not be completed.");
      setNotice(data.payment_status === "paid" ? "Payment verified successfully." : (data.message || "Payment is still being processed."));
      await loadOrder(orderNumber, trackingCode);
    } catch (err) { setError(err.message || "Payment verification could not be completed."); }
    finally { setBusy(false); }
  }

  const currency = order?.currency || config.business.currency || "ETB";
  return <main className="ff-order-tracking" style={{
    "--mp-primary": config.theme.primary, "--mp-secondary": config.theme.secondary,
    "--mp-bg": config.theme.background, "--mp-surface": config.theme.surface,
    "--mp-text": config.theme.text, "--mp-muted": config.theme.muted
  }}>
    <header><Link href="/" className="ff-order-tracking-brand">{config.brand.name}</Link><Link href="/shop">Continue shopping ↗</Link></header>
    <section className="ff-order-tracking-panel">
      <span>ORDER SUPPORT</span><h1>Track your order.</h1>
      <p>Enter the order reference and the private tracking code you received at checkout. Keep the code private.</p>
      <form onSubmit={(event) => { event.preventDefault(); loadOrder(); }}>
        <label>Order reference<input value={orderNumber} onChange={(event) => setOrderNumber(event.target.value.toUpperCase())} maxLength={10} minLength={10} required placeholder="10-character order reference"/></label>
        <label>Tracking code<input value={trackingCode} onChange={(event) => setTrackingCode(event.target.value)} minLength={32} maxLength={32} required autoComplete="off" placeholder="32-character private code"/></label>
        <button disabled={busy}>{busy ? "Checking…" : "Find order"}</button>
      </form>
      {error && <p className="ff-order-tracking-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {order && <article className="ff-order-tracking-result">
        <h2>Order #{order.order_number}</h2>
        <dl>
          <div><dt>Order status</dt><dd>{order.status}</dd></div>
          <div><dt>Payment status</dt><dd>{order.payment_status || "unpaid"}</dd></div>
          <div><dt>Payment method</dt><dd>{String(order.payment_method || "pay_at_pickup").replaceAll("_", " ")}</dd></div>
          <div><dt>Fulfilment</dt><dd>{order.fulfillment}</dd></div>
          <div><dt>Placed</dt><dd>{new Date(order.created_at).toLocaleString()}</dd></div>
        </dl>
        <ul>{(order.order_items || []).map((item) => <li key={item.id}>
          <span>{item.quantity} × {item.product_snapshot?.name || "Product"}</span>
          <strong>{money(item.line_total, currency)}</strong>
        </li>)}</ul>
        <div className="ff-order-tracking-total"><span>Total</span><strong>{money(order.total, currency)}</strong></div>
        {order.fulfillment_issue && <p className="ff-order-tracking-error" role="alert">{order.fulfillment_issue}</p>}
        {order.payment_method === "chapa" && order.payment_status !== "paid" && order.status !== "cancelled" && <>
          <button type="button" onClick={initializePayment} disabled={busy}>{busy ? "Opening…" : "Continue / retry online payment"}</button>
          <button type="button" className="secondary" onClick={verifyPayment} disabled={busy}>{busy ? "Verifying…" : "Check online payment status"}</button>
        </>}
        <p className="ff-order-tracking-note">For delivery updates or payment questions, contact {config.brand.name} directly.</p>
      </article>}
    </section>
    <footer>{config.brand.name}</footer>
  </main>;
}
