import { NextRequest, NextResponse } from "next/server";
import { clientKey, createRateLimiter, tooManyRequests } from "@/lib/rate-limit";
import { searchGifs } from "@/lib/gif-provider";
const rateLimit = createRateLimiter(30, 60_000);

export async function GET(request: NextRequest) {
  const limited = rateLimit(clientKey(request));
  if (!limited.allowed) return tooManyRequests(limited.retryAfter);
  try {
    return NextResponse.json(
      await searchGifs(
        (request.nextUrl.searchParams.get("query") || "").slice(0, 200),
      ),
    );
  } catch {
    return NextResponse.json(
      { error: "GIF search is unavailable." },
      { status: 502 },
    );
  }
}
