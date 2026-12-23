"use client";
import "./order-payment.css";
import { useEffect, useState } from "react";
import Link from "next/link";

export default function ClientPaymentReturn({ config }) {
  const [state, setState] = useState("checking");
  const [message, setMessage] = useState("Checking your payment with Chapa…");
  const [orderNumber, setOrderNumber] = useState("");

  useEffect(() => {
    let active = true;
    async function verify() {
      try {
        const saved = JSON.parse(sessionStorage.getItem("frontendforge:last-order:" + config.slug) || "null");
        if (!saved?.order_number || !saved?.tracking_code) {
          if (active) { setState("manual"); setMessage("Your order tracking details are not available in this browser tab. Use the order reference and tracking code from checkout to check payment."); }
          return;
        }
        setOrderNumber(saved.order_number);
        const response = await fetch("/api/storefront/" + encodeURIComponent(config.business.storeSlug) + "/payments/chapa/verify", {
          method: "POST", headers: { "Content-Type": "application/json" },
          credentials: "same-origin", cache: "no-store",
          body: JSON.stringify({ order_number: saved.order_number, tracking_code: saved.tracking_code })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || "Payment verification could not be completed.");
        if (active) {
          setState(data.payment_status === "paid" ? "paid" : "pending");
          setMessage(data.payment_status === "paid"
            ? "Your payment has been verified. The store will continue processing your order."
            : (data.message || "Chapa has not confirmed the payment yet. You can check again from order tracking."));
        }
      } catch (error) {
        if (active) { setState("error"); setMessage(error.message || "Payment verification could not be completed."); }
      }
    }
    verify();
    return () => { active = false; };
  }, [config.slug, config.business.storeSlug]);

  return <main className="ff-payment-return" style={{
    "--mp-primary": config.theme.primary, "--mp-secondary": config.theme.secondary,
    "--mp-bg": config.theme.background, "--mp-surface": config.theme.surface,
    "--mp-text": config.theme.text, "--mp-muted": config.theme.muted
  }}>
    <section>
      <span>{config.brand.name}</span>
      <h1>{state === "paid" ? "Payment verified" : state === "checking" ? "Checking payment" : "Payment status"}</h1>
      <p role="status">{message}</p>
      {orderNumber && <p>Order reference: <strong>{orderNumber}</strong></p>}
      <Link href="/track-order">Track your order ↗</Link>
      <Link href="/shop">Return to shop ↗</Link>
    </section>
  </main>;
}
