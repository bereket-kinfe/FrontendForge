"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { changeCommerceQuantity, commerceCartTotals } from "@/lib/commerce-cart.mjs";
import { buildStorefrontOrderPayload } from "@/lib/commerce-storefront.mjs";
import "./ClientMultiPage.css";

export default function ClientCommerceCheckout({ config, mode = "checkout" }) {
  const key = config.slug + "-commerce-cart";
  const databaseOrdering = config.integrations?.ordering?.provider === "FrontendForge Store Orders (Supabase)" && Boolean(config.business?.storeSlug);
  const [cart, setCart] = useState([]);
  const [ready, setReady] = useState(false);
  const [storefront, setStorefront] = useState(null);
  const [catalogLoading, setCatalogLoading] = useState(databaseOrdering);
  const [submitting, setSubmitting] = useState(false);
  const [successOrder, setSuccessOrder] = useState(null);
  const [trackingCode, setTrackingCode] = useState("");
  const [form, setForm] = useState({
    name: "", phone: "", email: "", address: "",
    fulfillment: config.business.fulfillment?.includes("delivery") ? "Delivery" : "Pickup",
    paymentMethod: "pay_at_pickup",
    notes: ""
  });
  const [notice, setNotice] = useState("");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      setCart(Array.isArray(saved) ? saved : []);
    } catch { setCart([]); }
    setReady(true);
  }, [key]);
  useEffect(() => { if (ready) localStorage.setItem(key, JSON.stringify(cart)); }, [cart, key, ready]);

  useEffect(() => {
    if (!databaseOrdering) return undefined;
    const controller = new AbortController();
    setCatalogLoading(true);
    fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/products", {
      signal: controller.signal, credentials: "same-origin", cache: "no-store"
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "The connected store settings could not be loaded.");
      setStorefront(data.store || null);
      const preferred = data.store?.delivery_enabled ? "Delivery" : (data.store?.pickup_enabled ? "Pickup" : "");
      const methods = Array.isArray(data.store?.payment_methods) && data.store.payment_methods.length ? data.store.payment_methods : ["pay_at_pickup"];
      setForm((current) => ({
        ...current,
        ...(preferred ? { fulfillment: preferred } : {}),
        paymentMethod: methods.includes(current.paymentMethod) ? current.paymentMethod : methods[0]
      }));
      setNotice("");
    }).catch((error) => {
      if (error.name !== "AbortError") setNotice(error.message || "The connected store settings could not be loaded.");
    }).finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [databaseOrdering, config.business?.storeSlug]);

  const totals = useMemo(() => commerceCartTotals(cart), [cart]);
  const minimumOrderValue = Math.max(0, Number(storefront?.minimum_order_value ?? config.business.minimumOrderValue ?? 0));
  const freeDeliveryThreshold = Math.max(0, Number(storefront?.free_delivery_threshold ?? config.business.freeDeliveryThreshold ?? 0));
  const minimumFee = Math.max(0, Number(storefront?.delivery_fee ?? config.business.deliveryFee ?? 0));
  const belowMinimum = minimumOrderValue > 0 && totals.subtotal > 0 && totals.subtotal < minimumOrderValue;
  const pickupOnly = cart.some((item) => item.deliveryEligible === false);
  const allowedFulfillment = storefront
    ? [storefront.pickup_enabled ? "Pickup" : null, storefront.delivery_enabled ? "Delivery" : null].filter(Boolean)
    : (config.business.fulfillment || ["pickup"]).map((item) => item === "delivery" ? "Delivery" : "Pickup");
  const fulfillmentUnavailable = allowedFulfillment.length === 0 || (pickupOnly && !allowedFulfillment.includes("Pickup"));
  const fulfillment = pickupOnly ? "Pickup" : (allowedFulfillment.includes(form.fulfillment) ? form.fulfillment : (allowedFulfillment[0] || "Pickup"));
  const hasFreeDelivery = fulfillment === "Delivery" && freeDeliveryThreshold > 0 && totals.subtotal >= freeDeliveryThreshold;
  const deliveryFee = fulfillment === "Delivery" && !hasFreeDelivery ? minimumFee : 0;
  const total = totals.subtotal + deliveryFee;
  const currency = storefront?.currency || config.business.currency || "ETB";
  const locale = config.business.locale || "en";
  const paymentMethods = (Array.isArray(storefront?.payment_methods) && storefront.payment_methods.length ? storefront.payment_methods : ["pay_at_pickup"])
    .filter((method) => ["chapa", "pay_at_pickup", "cash_on_delivery", "bank_transfer"].includes(method));
  const selectedPaymentMethod = paymentMethods.includes(form.paymentMethod) ? form.paymentMethod : (paymentMethods[0] || "pay_at_pickup");
  const paymentLabels = { chapa: "Chapa online checkout", pay_at_pickup: "Pay at pickup", cash_on_delivery: "Cash on delivery", bank_transfer: "Bank transfer" };
  const money = (value) => {
    try { return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
    catch { return currency + " " + Number(value || 0).toLocaleString(); }
  };

  useEffect(() => {
    if (pickupOnly && form.fulfillment !== "Pickup") setForm((current) => ({ ...current, fulfillment: "Pickup" }));
    else if (allowedFulfillment.length && !allowedFulfillment.includes(form.fulfillment)) {
      setForm((current) => ({ ...current, fulfillment: allowedFulfillment[0] }));
    }
  }, [pickupOnly, allowedFulfillment.join("|"), form.fulfillment]);

  function update(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function initializeOnlinePayment(orderNumber, code) {
    setSubmitting(true);
    try {
      const response = await fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/payments/chapa/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ order_number: orderNumber, tracking_code: code })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !data.checkout_url) throw new Error(data.error || "Chapa payment could not be started.");
      window.location.assign(data.checkout_url);
    } catch (error) {
      setNotice(error.message || "Online payment could not be started. Your order is saved; retry it or use order tracking.");
    } finally { setSubmitting(false); }
  }

  async function submit(event) {
    event.preventDefault();
    setNotice("");
    if (successOrder) return;
    if (!cart.length) { setNotice("Your cart is empty. Add products before checkout."); return; }
    if (fulfillmentUnavailable) { setNotice("This store has not enabled pickup or delivery. Contact the store to place an order."); return; }
    if (belowMinimum) { setNotice("The minimum order is " + money(minimumOrderValue) + ". Add " + money(minimumOrderValue - totals.subtotal) + " more."); return; }
    if (fulfillment === "Delivery" && pickupOnly) { setNotice("Your cart contains a pickup-only product. Choose pickup to continue."); return; }
    if (fulfillment === "Delivery" && !form.address.trim()) { setNotice("Enter a delivery address or choose pickup."); return; }

    if (databaseOrdering) {
      setSubmitting(true);
      try {
        const payload = buildStorefrontOrderPayload(cart, { ...form, fulfillment, paymentMethod: selectedPaymentMethod });
        const response = await fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || "Your order could not be submitted. Please review your details and try again.");
        const code = String(data.tracking_code || "");
        const savedOrder = { ...(data.order || {}), payment_method: data.order?.payment_method || selectedPaymentMethod };
        setSuccessOrder(savedOrder);
        setTrackingCode(code);
        if (code && savedOrder.order_number) {
          sessionStorage.setItem("frontendforge:last-order:" + config.slug, JSON.stringify({
            order_number: savedOrder.order_number,
            tracking_code: code,
            payment_method: savedOrder.payment_method
          }));
        }
        setCart([]);
        localStorage.setItem(key, "[]");
        setNotice("Your order has been submitted successfully.");
      } catch (error) {
        setNotice(error.message || "Your order could not be submitted. Please try again.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const lines = [
      "Hello " + config.brand.name + ", I'd like to place an order:",
      ...cart.map((item) => item.quantity + " × " + item.name + " — " + money(item.price * item.quantity)),
      "Subtotal: " + money(totals.subtotal),
      "Fulfilment: " + fulfillment,
      ...(hasFreeDelivery ? ["Delivery fee: Free (minimum basket threshold reached)"] : []),
      ...(fulfillment === "Delivery" ? ["Delivery fee: " + money(deliveryFee), "Address: " + form.address] : []),
      "Estimated total: " + money(total),
      "Name: " + form.name,
      "Phone: " + form.phone,
      ...(form.email ? ["Email: " + form.email] : []),
      ...(form.notes ? ["Notes: " + form.notes] : []),
      "Please confirm availability and final charges."
    ].join("\n");
    const text = encodeURIComponent(lines);
    const phone = String(config.contact.whatsapp || config.contact.phone || "").replace(/\D/g, "");
    const url = phone
      ? "https://wa.me/" + phone + "?text=" + text
      : config.contact.email
        ? "mailto:" + config.contact.email + "?subject=" + encodeURIComponent("Order — " + config.brand.name) + "&body=" + text
        : "";
    if (!url) { setNotice("Add a verified WhatsApp number or email address to enable order enquiries."); return; }
    window.open(url, "_blank", "noopener,noreferrer");
    setNotice("Your order message is ready. Complete the send action in WhatsApp or your email app.");
  }

  return <div className="ff-checkout-layout">
    <section className="ff-checkout-items">
      <div className="ff-page-eyebrow">{mode === "cart" ? "YOUR SELECTION" : "REVIEW YOUR ORDER"}</div>
      <h2>{mode === "cart" ? "Your shopping bag" : "Order summary"}</h2>
      {successOrder && <div className="ff-checkout-rule-note" role="status">
        <strong>Order received</strong>
        <p>Reference: {successOrder.order_number || successOrder.id || "Submitted"}</p>
        <p>Order status: {successOrder.status || "pending"}</p>
        <p>Payment status: {successOrder.payment_status || "unpaid"}</p>
        <p>Server-calculated total: {money(Number(successOrder.total ?? total))}</p>
        {trackingCode && <p><strong>Save this one-time tracking code:</strong> <code>{trackingCode}</code></p>}
        <p><Link href="/track-order">Track your order ↗</Link></p>
        {successOrder.payment_method === "chapa" && successOrder.payment_status !== "paid" && trackingCode &&
          <button type="button" onClick={() => initializeOnlinePayment(successOrder.order_number, trackingCode)} disabled={submitting}>
            {submitting ? "Opening Chapa…" : "Continue to Chapa payment ↗"}
          </button>}
      </div>}
      {!cart.length ? <div className="ff-empty-cart"><p>{successOrder ? "Your order has been recorded and your bag is now empty." : "Your bag is empty."}</p><Link className="ff-page-button" href="/shop">Continue shopping ↗</Link></div> : <>
        {cart.map((item) => <article className="ff-checkout-line" key={item.id}>
          {item.image ? <img src={item.image} alt={item.name}/> : <span className="ff-checkout-placeholder">✦</span>}
          <div><strong>{item.name}</strong><small>{money(item.price)} each</small><div className="ff-qty">
            <button type="button" onClick={() => setCart((current) => changeCommerceQuantity(current, item.id, -1))} aria-label={"Decrease " + item.name}>−</button>
            <b>{item.quantity}</b>
            <button type="button" disabled={item.trackStock && item.quantity >= item.stock} onClick={() => setCart((current) => changeCommerceQuantity(current, item.id, 1))} aria-label={"Increase " + item.name}>＋</button>
          </div></div>
          <strong>{money(item.price * item.quantity)}</strong>
        </article>)}
        <div className="ff-checkout-total"><span>Subtotal</span><strong>{money(totals.subtotal)}</strong></div>
      </>}
    </section>
    {!successOrder && <section className="ff-checkout-form-wrap">
      <div className="ff-page-eyebrow">CUSTOMER DETAILS</div><h2>Delivery or pickup</h2>
      {databaseOrdering && catalogLoading && <p role="status">Checking store availability and fulfilment settings…</p>}
      <form className="ff-lead-form" onSubmit={submit}>
        <div className="ff-lead-grid">
          <label>Full name *<input name="name" value={form.name} onChange={update} required autoComplete="name"/></label>
          <label>Phone *<input name="phone" type="tel" value={form.phone} onChange={update} required autoComplete="tel"/></label>
          <label>Email<input name="email" type="email" value={form.email} onChange={update}/></label>
          {databaseOrdering && <label className="ff-lead-wide">Payment method
            <select name="paymentMethod" value={selectedPaymentMethod} onChange={update} disabled={paymentMethods.length <= 1}>
              {paymentMethods.map((method) => <option key={method} value={method}>{paymentLabels[method] || method}</option>)}
            </select>
          </label>}
          {allowedFulfillment.length > 1 && <label>Fulfilment<select name="fulfillment" value={fulfillment} onChange={update} disabled={pickupOnly}>
            {allowedFulfillment.map((item) => <option key={item}>{item}</option>)}
          </select></label>}
          {pickupOnly && <p className="ff-checkout-rule-note">At least one selected product is pickup-only, so delivery is unavailable for this basket.</p>}
          {fulfillment === "Delivery" && <label className="ff-lead-wide">Delivery address *<textarea name="address" rows={2} value={form.address} onChange={update} required autoComplete="street-address"/></label>}
          <label className="ff-lead-wide">Order notes<textarea name="notes" rows={3} value={form.notes} onChange={update}/></label>
        </div>
        <div className="ff-checkout-total"><span>Delivery fee</span><strong>{fulfillment === "Delivery" && hasFreeDelivery ? "Free" : money(deliveryFee)}</strong></div>
        {freeDeliveryThreshold > 0 && fulfillment === "Delivery" && <p className="ff-checkout-rule-note">{hasFreeDelivery ? "Free delivery threshold reached." : "Add " + money(freeDeliveryThreshold - totals.subtotal) + " for free delivery."}</p>}
        {belowMinimum && <p className="ff-checkout-rule-alert" role="status">Minimum order: {money(minimumOrderValue)}. Add {money(minimumOrderValue - totals.subtotal)} to continue.</p>}
        <div className="ff-checkout-total ff-checkout-grand"><span>Estimated total</span><strong>{money(total)}</strong></div>
        <button className="ff-page-button" disabled={!ready || submitting || catalogLoading || !cart.length || belowMinimum || fulfillmentUnavailable}>
          {submitting ? "Submitting order…" : databaseOrdering ? "Place order securely ↗" : "Continue order enquiry ↗"}
        </button>
        {notice && <p role="status" className="ff-lead-feedback">{notice}</p>}
        <small>{databaseOrdering
          ? "The server rechecks prices, options, delivery rules and stock. Chapa payments are verified server-side before the order is confirmed; offline payments are reconciled by the store."
          : "This enquiry does not process payment or confirm stock. The business confirms final availability and charges."}</small>
      </form>
    </section>}
  </div>;
}
