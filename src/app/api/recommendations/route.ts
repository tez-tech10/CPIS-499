import { NextRequest, NextResponse } from "next/server";
import { clientKey, createRateLimiter, tooManyRequests } from "@/lib/rate-limit";
import { getRecommendations } from "@/lib/recommendations/server";
import {
  RecommendationRequestError,
  verifyRecommendationUser,
} from "@/lib/recommendations/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// AI calls cost money: 10 per minute per client.
const rateLimit = createRateLimiter(10, 60_000);

export async function GET(request: NextRequest) {
  const limited = rateLimit(clientKey(request));
  if (!limited.allowed) return tooManyRequests(limited.retryAfter);
  const headers = {
    "Cache-Control": "private, no-store",
    Vary: "Authorization",
  };
  try {
    const { uid, token } = await verifyRecommendationUser(
      request.headers.get("authorization"),
    );
    const response = await getRecommendations(
      uid,
      token,
      request.nextUrl.searchParams.get("refresh") === "1",
      request.nextUrl.searchParams.get("activity") === "1",
    );
    return NextResponse.json(response, { headers });
  } catch (error) {
    const status =
      error instanceof RecommendationRequestError ? error.status : 503;
    return NextResponse.json(
      {
        error:
          error instanceof RecommendationRequestError
            ? error.message
            : "Your recommendations are temporarily unavailable. Please try again.",
      },
      { status, headers },
    );
  }
}
