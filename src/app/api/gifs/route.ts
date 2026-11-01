import { NextRequest, NextResponse } from "next/server";
import { searchGifs } from "@/lib/gif-provider";
export async function GET(request: NextRequest) {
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
