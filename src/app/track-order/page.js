import { notFound } from "next/navigation";
import ClientOrderTracking from "@/components/client/ClientOrderTracking";
import { readClientConfig } from "@/lib/client-config.mjs";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };
export default function TrackOrderPage() {
  const config = readClientConfig();
  if (!["ecommerce", "grocery"].includes(config.template) || config.integrations?.ordering?.provider !== "FrontendForge Store Orders (Supabase)" || !config.business?.storeSlug) notFound();
  return <ClientOrderTracking config={config} />;
}
