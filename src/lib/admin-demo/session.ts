/**
 * Demo admin session — password gate for the demonstration admin panel.
 *
 * The password lives only in the server environment variable
 * ADMIN_DEMO_PASSWORD (set in Netlify). The browser never sees it, and the
 * sample data is only sent after a successful login.
 *
 * Login flow:
 *  1. The browser POSTs the typed password to /api/admin-demo.
 *  2. The server compares it with ADMIN_DEMO_PASSWORD in constant time.
 *  3. On success it sets an httpOnly cookie "<expiry>.<signature>", where the
 *     signature is an HMAC-SHA256 of the expiry. Changing the password
 *     invalidates every existing session, because the key is derived from it.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "yml_admin_demo";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
export const MIN_PASSWORD_LENGTH = 8;

/** The configured password, or null when the demo is not set up. */
export function configuredPassword(env: Record<string, string | undefined> = process.env) {
  const value = env.ADMIN_DEMO_PASSWORD?.trim();
  return value && value.length >= MIN_PASSWORD_LENGTH ? value : null;
}

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest();

/** Constant-time comparison: the time taken never reveals how close a guess was. */
export function passwordMatches(attempt: unknown, password: string) {
  if (typeof attempt !== "string" || attempt.length > 200) return false;
  return timingSafeEqual(digest(attempt), digest(password));
}

function signingKey(password: string) {
  return digest("yml-admin-demo-session-key:" + password);
}

function sign(expiry: number, password: string) {
  return createHmac("sha256", signingKey(password))
    .update("yml-admin-demo:" + expiry)
    .digest("base64url");
}

export function createSessionToken(password: string, now = Date.now()) {
  const expiry = now + SESSION_TTL_MS;
  return `${expiry}.${sign(expiry, password)}`;
}

export function isValidSession(
  token: string | undefined,
  password: string,
  now = Date.now(),
) {
  if (!token || token.length > 200) return false;
  const [expiryText, signature, extra] = token.split(".");
  if (extra !== undefined || !/^\d{10,16}$/.test(expiryText || "") || !signature)
    return false;
  const expiry = Number(expiryText);
  if (!Number.isFinite(expiry) || expiry <= now || expiry > now + SESSION_TTL_MS)
    return false;
  const expected = Buffer.from(sign(expiry, password));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
