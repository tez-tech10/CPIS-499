import { NextRequest, NextResponse } from "next/server";
import { clientKey, createRateLimiter, tooManyRequests } from "@/lib/rate-limit";
import {
  getMediaDetails,
  searchMedia,
  type SearchCategory,
} from "@/lib/media-provider";

// 60 searches per minute per client: plenty for typing, blocks scraping.
const rateLimit = createRateLimiter(60, 60_000);

// Successful lookups are safe to cache briefly at the CDN. Netlify's cache
// ignores query strings unless told otherwise, which would serve one search's
// result for every other search — so "Netlify-Vary: query" is essential.
const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=60",
  "CDN-Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
  "Netlify-CDN-Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
  "Netlify-Vary": "query",
  Vary: "Accept-Encoding",
};
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const limited = rateLimit(clientKey(request));
  if (!limited.allowed) return tooManyRequests(limited.retryAfter);
  const params = request.nextUrl.searchParams;
  const category = params.get("category") || "all";
  const type = params.get("type");
  const allowed = ["movie", "tv", "anime", "game", "music"];
  if (
    (type && !allowed.includes(type)) ||
    (!type && ![...allowed, "all"].includes(category))
  )
    return NextResponse.json(
      { error: "Unknown media category." },
      { status: 400, headers: NO_STORE },
    );
  try {
    if (type) {
      const item = await getMediaDetails(
        type,
        (params.get("id") || "").slice(0, 500),
      );
      // Never cache a miss: a provider hiccup must not stick for minutes.
      if (!item)
        return NextResponse.json(
          { error: "This title could not be found." },
          { status: 404, headers: NO_STORE },
        );
      return NextResponse.json(item, { headers: CACHE_HEADERS });
    }
    const results = await searchMedia(
      (params.get("query") || "").trim().slice(0, 200),
      category as SearchCategory,
    );
    return NextResponse.json(Array.isArray(results) ? results : [], {
      headers: CACHE_HEADERS,
    });
  } catch {
    return NextResponse.json(
      { error: "Media search is unavailable. Please try again shortly." },
      { status: 502, headers: NO_STORE },
    );
  }
}
