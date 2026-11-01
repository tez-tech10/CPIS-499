import { NextRequest, NextResponse } from "next/server";
import { clientKey, createRateLimiter, tooManyRequests } from "@/lib/rate-limit";
import {
  getMediaDetails,
  searchMedia,
  type SearchCategory,
} from "@/lib/media-provider";

// 60 searches per minute per client: plenty for typing, blocks scraping.
const rateLimit = createRateLimiter(60, 60_000);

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
      { status: 400 },
    );
  try {
    const result = type
      ? await getMediaDetails(type, (params.get("id") || "").slice(0, 500))
      : await searchMedia(
          (params.get("query") || "").trim().slice(0, 200),
          category as SearchCategory,
        );
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
    });
  } catch {
    return NextResponse.json(
      { error: "Media search is unavailable. Please try again shortly." },
      { status: 502 },
    );
  }
}
