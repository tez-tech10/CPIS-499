import { NextRequest, NextResponse } from "next/server";
import { clientKey, createRateLimiter, tooManyRequests } from "@/lib/rate-limit";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  configuredPassword,
  createSessionToken,
  isValidSession,
  passwordMatches,
} from "@/lib/admin-demo/session";
import { buildDemoDataset } from "@/lib/admin-demo/sample-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 5 password attempts per minute per client: slows down guessing.
const loginLimit = createRateLimiter(5, 60_000);
const NO_STORE = { "Cache-Control": "no-store", "Netlify-CDN-Cache-Control": "no-store" };

const notConfigured = () =>
  NextResponse.json(
    { error: "Demo admin is not set up. Add ADMIN_DEMO_PASSWORD in the server settings." },
    { status: 503, headers: NO_STORE },
  );

/** Session check: returns the sample data only to a logged-in demo admin. */
export async function GET(request: NextRequest) {
  const password = configuredPassword();
  if (!password) return notConfigured();
  if (!isValidSession(request.cookies.get(SESSION_COOKIE)?.value, password))
    return NextResponse.json({ authenticated: false }, { status: 401, headers: NO_STORE });
  return NextResponse.json(
    { authenticated: true, data: buildDemoDataset() },
    { headers: NO_STORE },
  );
}

/** Login: compares the typed password on the server, then sets the session cookie. */
export async function POST(request: NextRequest) {
  const limited = loginLimit(clientKey(request));
  if (!limited.allowed) return tooManyRequests(limited.retryAfter);
  const password = configuredPassword();
  if (!password) return notConfigured();
  const body = await request.json().catch(() => null);
  if (!passwordMatches(body?.password, password))
    return NextResponse.json({ error: "Incorrect password." }, { status: 401, headers: NO_STORE });
  const response = NextResponse.json(
    { authenticated: true, data: buildDemoDataset() },
    { headers: NO_STORE },
  );
  response.cookies.set(SESSION_COOKIE, createSessionToken(password), {
    httpOnly: true, // not readable by page scripts
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/admin-demo",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return response;
}

/** Logout: clears the session cookie. */
export async function DELETE() {
  const response = NextResponse.json({ authenticated: false }, { headers: NO_STORE });
  response.cookies.set(SESSION_COOKIE, "", { path: "/api/admin-demo", maxAge: 0 });
  return response;
}
