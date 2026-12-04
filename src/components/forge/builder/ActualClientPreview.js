"use client";

import { useEffect, useState } from "react";

function normalizeRouteInput(value) {
  const raw = String(value || "/").trim();
  if (!raw || raw === "/") return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("://")) return null;
  return raw;
}

const VIEWPORTS = [
  { id: "desktop", label: "Desktop", width: 1440 },
  { id: "tablet", label: "Tablet", width: 820 },
  { id: "mobile", label: "Mobile", width: 390 }
];

export default function ActualClientPreview({ slug, title = "Actual generated website", defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [refreshKey, setRefreshKey] = useState(0);
  const [viewport, setViewport] = useState("desktop");
  const [expanded, setExpanded] = useState(false);
  const [frameStatus, setFrameStatus] = useState("loading");
  const [activeRoute, setActiveRoute] = useState("/");
  const [routeInput, setRouteInput] = useState("/");
  const [routes, setRoutes] = useState([{ path: "/", label: "Home" }]);
  const [routeError, setRouteError] = useState("");

  useEffect(() => {
    if (!slug) return undefined;
    let current = true;
    fetch(`/api/forge/projects?slug=${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.ok || !data.config || !current) return;
        const config = data.config;
        const next = [{ path: "/", label: "Home" }];
        for (const page of config.pageRoutes || []) {
          if (!page?.slug || page.slug === "home" || String(page.slug).includes("[")) continue;
          next.push({ path: `/${page.slug}`, label: page.label || page.title || page.slug });
        }
        const firstProduct = config.products?.[0];
        if (firstProduct) {
          next.push({ path: `/products/${firstProduct.id || firstProduct.slug}`, label: "Example product" });
        }
        const firstCategory = config.products?.find((product) => product.category)?.category;
        if (firstCategory) {
          const categorySlug = String(firstCategory).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          next.push({ path: `/collections/${categorySlug}`, label: "Example collection" });
        }
        if (["ecommerce", "grocery", "furniture"].includes(config.template)) {
          next.push({ path: "/cart", label: "Cart" }, { path: "/checkout", label: "Checkout" });
        }
        if (config.orderEnabled) next.push({ path: `/order/${config.slug}`, label: "Order" });
        const unique = [...new Map(next.map((item) => [item.path, item])).values()];
        setRoutes(unique);
      })
      .catch(() => {});
    return () => { current = false; };
  }, [slug]);

  useEffect(() => {
    if (!slug) return undefined;
    function handlePreviewMessage(event) {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== "frontendforge:preview-route" || data.slug !== slug) return;
      const nextPath = normalizeRouteInput(data.path);
      if (!nextPath) return;
      setActiveRoute(nextPath);
      setRouteInput(nextPath);
      setRouteError("");
    }
    window.addEventListener("message", handlePreviewMessage);
    return () => window.removeEventListener("message", handlePreviewMessage);
  }, [slug]);

  if (!slug) return null;

  const src = "/forge/preview/" + encodeURIComponent(slug);
  const selectedViewport = VIEWPORTS.find((item) => item.id === viewport) || VIEWPORTS[0];

  function navigatePreview(nextValue) {
    const nextPath = normalizeRouteInput(nextValue);
    if (!nextPath) {
      setRouteError("Enter a local route beginning with /, such as /shop.");
      return;
    }
    setRouteError("");
    setRouteInput(nextPath);
    setActiveRoute(nextPath);
    setFrameStatus("loading");
  }

  function submitRoute(event) {
    event.preventDefault();
    navigatePreview(routeInput);
  }

  function refreshPreview() {
    setFrameStatus("loading");
    setRefreshKey((value) => value + 1);
  }

  return (
    <section className={"forge-actual-preview-card" + (expanded ? " is-expanded" : "")} aria-label={title}>
      <header className="forge-actual-preview-header">
        <div className="forge-actual-preview-heading">
          <span className="forge-v3-eyebrow">ACTUAL GENERATED WEBSITE</span>
          <div className="forge-actual-preview-heading-row">
            <strong>{title}</strong>
            <span className="forge-actual-preview-live"><i/>LOCAL PREVIEW</span>
          </div>
          <small>Live rendering of the saved client project · {slug}</small>
        </div>
        <div className="forge-actual-preview-actions">
          <div className="forge-actual-preview-viewports" role="group" aria-label="Preview viewport">
            {VIEWPORTS.map((item) => (
              <button key={item.id} type="button" className={viewport === item.id ? "active" : ""} aria-pressed={viewport === item.id} onClick={() => setViewport(item.id)}>{item.label}</button>
            ))}
          </div>
          <button type="button" onClick={refreshPreview} aria-label="Refresh website preview">↻ Refresh</button>
          <a href={src + "?path=" + encodeURIComponent(activeRoute)} target="_blank" rel="noreferrer">Open full site ↗</a>
          {open && <button type="button" onClick={() => setExpanded((value) => !value)}>{expanded ? "Exit expanded view" : "Expand preview"}</button>}
          <button type="button" className="forge-actual-preview-toggle" onClick={() => { setExpanded(false); setOpen((value) => !value); }}>{open ? "Hide preview" : "Show preview"}</button>
        </div>
      </header>
      {open && (
        <>
        <div className="forge-actual-preview-route-tools">
          <form className="forge-actual-preview-route-form" onSubmit={submitRoute}>
            <label htmlFor={"forge-preview-route-" + slug}>Preview route</label>
            <input id={"forge-preview-route-" + slug} value={routeInput} onChange={(event) => setRouteInput(event.target.value)} aria-label="Preview route path" placeholder="/shop"/>
            <button type="submit">Go</button>
          </form>
          <div className="forge-actual-preview-route-list" aria-label="Quick preview routes">
            {routes.map((item) => (
              <button type="button" key={item.path} className={activeRoute === item.path ? "active" : ""} onClick={() => navigatePreview(item.path)}>{item.label}</button>
            ))}
            <button type="button" className="is-test-route" onClick={() => navigatePreview("/unsupported-check")}>Test 404</button>
          </div>
          {routeError && <p className="forge-actual-preview-route-error" role="alert">{routeError}</p>}
        </div>
        <div className={"forge-actual-preview-stage forge-actual-preview-stage-" + viewport}>
          <div className={"forge-actual-preview-frame forge-actual-preview-frame-" + viewport} style={{ width: "min(100%, " + selectedViewport.width + "px)" }}>
            <div className="forge-actual-preview-browserbar">
              <span className="forge-actual-preview-browser-dots" aria-hidden="true"><i/><i/><i/></span>
              <span className="forge-actual-preview-address">localhost:3000{activeRoute}</span>
              <span className={"forge-actual-preview-frame-status is-" + frameStatus} aria-live="polite">
                <i/>{frameStatus === "ready" ? "LIVE" : frameStatus === "error" ? "ERROR" : "LOADING"}
              </span>
            </div>
            <div className="forge-actual-preview-screen">
              {frameStatus === "loading" && <div className="forge-actual-preview-loading" aria-live="polite">Loading the generated website…</div>}
              {frameStatus === "error" && <div className="forge-actual-preview-error" role="alert">The local preview could not be loaded. Refresh the preview or open the site in a new tab.</div>}
              <iframe
                key={refreshKey}
                src={src + "?preview=" + refreshKey + "&path=" + encodeURIComponent(activeRoute)}
                title={title + " for " + slug + " · " + selectedViewport.label}
                loading="lazy"
                referrerPolicy="same-origin"
                sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
                onLoad={() => setFrameStatus("ready")}
                onError={() => setFrameStatus("error")}
              />
            </div>
          </div>
        </div>
        </>
      )}
      <footer className="forge-actual-preview-footer">
        <span>Rendered from the generated client configuration</span>
        <span>Desktop · Tablet · Mobile</span>
      </footer>
    </section>
  );
}
