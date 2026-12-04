"use client";
import "./furniture.css";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  FURNITURE_CART_KEY, buildFurnitureEnquiryMessage, buildFurnitureEnquiryUrl,
  formatFurnitureMoney, getFurnitureCartTotals, setFurnitureCartQuantity, removeFurnitureCartItem
} from "@/lib/furniture-store.mjs";

export default function FurnitureCheckout({ store, cartStorageKey = FURNITURE_CART_KEY, productBasePath = "/templates/furniture" }) {
  const [cart, setCart] = useState([]);
  const [ready, setReady] = useState(false);
  const [sent, setSent] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", email: "", city: "Addis Ababa", address: "", delivery: store.fulfillment?.includes("delivery") === false ? "Showroom pickup" : "Delivery", notes: "" });
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(cartStorageKey) || "[]");
      setCart(Array.isArray(saved) ? saved : []);
    } catch { setCart([]); }
    setReady(true);
  }, [cartStorageKey]);
  useEffect(() => { if (ready) localStorage.setItem(cartStorageKey, JSON.stringify(cart)); }, [cart, ready, cartStorageKey]);

  const totals = useMemo(() => getFurnitureCartTotals(cart), [cart]);
  const minimumOrderValue = Math.max(0, Number(store.minimumOrderValue || 0));
  const freeDeliveryThreshold = Math.max(0, Number(store.freeDeliveryThreshold || 0));
  const pickupOnly = cart.some((item) => item.deliveryEligible === false);
  const belowMinimum = minimumOrderValue > 0 && totals.subtotal > 0 && totals.subtotal < minimumOrderValue;
  useEffect(() => { if (pickupOnly) setForm((current) => ({ ...current, delivery: "Showroom pickup" })); }, [pickupOnly]);
  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const money = (value) => formatFurnitureMoney(value, store.currency, store.locale);
  const hasFreeDelivery = form.delivery === "Delivery" && freeDeliveryThreshold > 0 && totals.subtotal >= freeDeliveryThreshold;
  const deliveryFee = form.delivery === "Delivery" && !hasFreeDelivery ? Number(store.deliveryFee || 0) : 0;
  const total = totals.subtotal + deliveryFee;
  const message = buildFurnitureEnquiryMessage({ brandName: store.brandName, customer: form, cart, total, money }) + `\nDelivery fee: ${hasFreeDelivery ? "Free" : money(deliveryFee)}`;
  const whatsappUrl = buildFurnitureEnquiryUrl(store.whatsappNumber, message);
  const collectionHref = productBasePath ? `${productBasePath}/shop` : "/shop";
  const valid = Boolean(form.name.trim() && form.phone.trim() && cart.length > 0 && ready && !belowMinimum && !(pickupOnly && form.delivery === "Delivery"));

  function submit(event) {
    event.preventDefault();
    if (!cart.length) return;
    if (belowMinimum) { setSent(false); return; }
    if (pickupOnly && form.delivery === "Delivery") { setForm((current) => ({ ...current, delivery: "Showroom pickup" })); return; }
    if (!valid || !whatsappUrl) return;
    const popup = window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    if (!popup) window.location.assign(whatsappUrl);
    setSent(true);
  }

  return <main className="furniture-checkout">
    <div><span className="furniture-kicker">YOUR NEXT STEP</span><h1>Send your<br/><em>furniture enquiry.</em></h1><p>Share your contact and delivery details. {store.brandName} will confirm stock, final pricing and delivery.</p><Link href={collectionHref} className="furniture-text-link">← Continue shopping</Link></div>
    <form onSubmit={submit}>
      <h2>Contact details</h2>
      <div className="furniture-form-grid">
        <label>Full name *<input name="name" value={form.name} onChange={update} required autoComplete="name" maxLength="100"/></label>
        <label>Phone number *<input name="phone" value={form.phone} onChange={update} required autoComplete="tel" maxLength="30"/></label>
        <label>Email<input name="email" type="email" value={form.email} onChange={update} autoComplete="email" maxLength="120"/></label>
        <label>City<input name="city" value={form.city} onChange={update} maxLength="80"/></label>
        {form.delivery === "Delivery" && <label className="wide">Delivery address<textarea name="address" value={form.address} onChange={update} rows="2" maxLength="500" required/></label>}{pickupOnly && <p className="furniture-rule-note">Your enquiry includes a pickup-only product, so delivery is unavailable.</p>}
        <label>Fulfilment<select name="delivery" value={pickupOnly ? "Showroom pickup" : form.delivery} onChange={update} disabled={pickupOnly || store.fulfillment?.includes("delivery") === false}><option disabled={pickupOnly || store.fulfillment?.includes("delivery") === false}>Delivery</option><option>Showroom pickup</option></select></label>
        <label className="wide">Additional notes<textarea name="notes" value={form.notes} onChange={update} rows="3" placeholder="Preferred delivery time, dimensions, questions…" maxLength="1000"/></label>
      </div>
      <div className="furniture-checkout-summary"><h3>Order summary</h3>
        {cart.length === 0 ? <p>Your enquiry bag is empty. <Link href={collectionHref}>Choose a piece first.</Link></p> : cart.map((item) => <p className="furniture-checkout-line" key={item.key || item.id}><span>{item.name}<small>{[item.material, item.color, item.size, ...(item.optionLabels || [])].filter(Boolean).join(" · ")} · {money(item.price)} each</small><span className="furniture-checkout-quantity"><button type="button" onClick={() => setCart((current) => setFurnitureCartQuantity(current, item.key || item.id, item.quantity - 1))} aria-label={`Decrease ${item.name}`}>−</button><b>{item.quantity}</b><button type="button" disabled={item.trackStock && item.quantity >= item.stock} onClick={() => setCart((current) => setFurnitureCartQuantity(current, item.key || item.id, item.quantity + 1))} aria-label={`Increase ${item.name}`}>＋</button><button type="button" onClick={() => setCart((current) => removeFurnitureCartItem(current, item.key || item.id))}>Remove</button></span></span><strong>{money(item.price * item.quantity)}</strong></p>)}
        <div className="sum-total"><span>Estimated subtotal</span><strong>{money(totals.subtotal)}</strong></div><div className="sum-total"><span>Delivery fee</span><strong>{hasFreeDelivery ? "Free" : money(deliveryFee)}</strong></div>{freeDeliveryThreshold > 0 && form.delivery === "Delivery" && <p className="furniture-rule-note">{hasFreeDelivery ? "Free delivery threshold reached." : "Add " + money(freeDeliveryThreshold - totals.subtotal) + " for free delivery."}</p>}{belowMinimum && <p className="furniture-rule-alert">Minimum order: {money(minimumOrderValue)}. Add {money(minimumOrderValue - totals.subtotal)} to continue.</p>}<div className="sum-total"><span>Estimated total</span><strong>{money(total)}</strong></div>
        <small>{store.deliveryNote || "Delivery fees and lead times are confirmed by the showroom."} This is an enquiry, not a payment.</small>
      </div>
      <button className="furniture-button dark" disabled={!valid || !whatsappUrl}>Send enquiry on WhatsApp ↗</button>
      {!store.whatsappNumber && <p role="alert">Add a verified WhatsApp number in `src/config/furniture-store.js` to enable enquiries.</p>}
      {sent && <p role="status" className="furniture-added-message">Your enquiry was opened in WhatsApp. Please press Send there to submit it.</p>}
    </form>
  </main>;
}
