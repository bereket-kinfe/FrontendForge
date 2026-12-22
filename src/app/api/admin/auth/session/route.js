import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/server/origin.mjs";
import { getSupabaseConfig, supabaseRequest, sessionCookieName, refreshCookieName } from "@/lib/server/supabase.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function setSessionCookies(response, session) {
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(sessionCookieName(), session.access_token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: Math.max(60, Math.min(Number(session.expires_in) || 3600, 60 * 60 * 24)) });
  if (session.refresh_token) response.cookies.set(refreshCookieName(), session.refresh_token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 60 });
}
export async function POST(request) {
  if (!assertSameOrigin(request)) return NextResponse.json({ ok: false, error: "This request origin is not allowed." }, { status: 403 });
  if (!getSupabaseConfig()) return NextResponse.json({ ok: false, error: "Supabase is not configured." }, { status: 503 });
  const accessToken = request.cookies.get(sessionCookieName())?.value;
  const refreshToken = request.cookies.get(refreshCookieName())?.value;
  if (accessToken) {
    try {
      const user = await supabaseRequest("/auth/v1/user", { accessToken });
      if (user?.id) return NextResponse.json({ ok: true, user: { id: user.id, email: user.email } });
    } catch {}
  }
  if (!refreshToken) return NextResponse.json({ ok: false, error: "Your session has expired. Sign in again." }, { status: 401 });
  try {
    const session = await supabaseRequest("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: refreshToken } });
    if (!session?.access_token || !session?.user?.id) throw new Error("Session refresh did not return a valid session.");
    const response = NextResponse.json({ ok: true, user: { id: session.user.id, email: session.user.email } });
    setSessionCookies(response, session);
    return response;
  } catch {
    const response = NextResponse.json({ ok: false, error: "Your session has expired. Sign in again." }, { status: 401 });
    response.cookies.set(sessionCookieName(), "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
    response.cookies.set(refreshCookieName(), "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
    return response;
  }
}