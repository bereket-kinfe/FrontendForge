"use client";

import { useRouter } from "next/navigation";

export default function ClientPreviewNavigation({ slug, children }) {
  const router = useRouter();

  function handleClickCapture(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const target = event.target;
    const anchor = target instanceof Element ? target.closest("a[href]") : null;
    if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;

    const rawHref = anchor.getAttribute("href") || "";
    if (!rawHref || rawHref.startsWith("#") || /^(mailto:|tel:|sms:|javascript:)/i.test(rawHref)) return;

    let destination;
    try {
      destination = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }
    if (destination.origin !== window.location.origin) return;
    if (destination.pathname.startsWith("/_next/") || destination.pathname.startsWith("/api/")) return;
    if (destination.pathname.startsWith("/forge/preview/")) return;

    const nextPath = destination.pathname + destination.search + destination.hash;
    event.preventDefault();
    event.stopPropagation();

    router.push(`/forge/preview/${encodeURIComponent(slug)}?path=${encodeURIComponent(nextPath)}`, { scroll: false });

    if (window.parent !== window) {
      window.parent.postMessage({
        type: "frontendforge:preview-route",
        slug,
        path: nextPath
      }, window.location.origin);
    }
  }

  return <div className="forge-preview-navigation" onClickCapture={handleClickCapture}>{children}</div>;
}
