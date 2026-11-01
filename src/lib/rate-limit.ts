import { NextResponse, type NextRequest } from "next/server";

/**
 * Fixed-window rate limiter kept in server memory.
 *
 * On serverless hosting each warm instance has its own memory, so this is a
 * best-effort guard against a single client exhausting third-party API quotas
 * (TMDB, RAWG, Last.fm, GIF, Gemini). A shared store such as Redis would be
 * needed for strict global limits.
 */
export function createRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now,
) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return function check(key: string) {
    const time = now();
    // Opportunistic cleanup keeps memory bounded.
    if (hits.size > 5000)
      for (const [k, v] of hits) if (v.resetAt <= time) hits.delete(k);
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= time) {
      hits.set(key, { count: 1, resetAt: time + windowMs });
      return { allowed: true, remaining: limit - 1, retryAfter: 0 };
    }
    entry.count += 1;
    const allowed = entry.count <= limit;
    return {
      allowed,
      remaining: Math.max(0, limit - entry.count),
      retryAfter: allowed ? 0 : Math.ceil((entry.resetAt - time) / 1000),
    };
  };
}

export function clientKey(request: NextRequest) {
  return (
    request.headers.get("x-nf-client-connection-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

export function tooManyRequests(retryAfter: number) {
  return NextResponse.json(
    { error: "Too many requests. Please slow down and try again shortly." },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfter), "Cache-Control": "no-store" },
    },
  );
}
