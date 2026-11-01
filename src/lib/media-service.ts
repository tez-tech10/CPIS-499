import type { MediaType } from "./media-model";
export type { MediaType } from "./media-model";
export type SearchCategory = MediaType | "all";
import type { MediaItem } from "./media-model";
export type { MediaItem } from "./media-model";

export function getUserMediaDocId(media: Pick<MediaItem, "id" | "type">) {
  return media.type + "_" + media.id;
}

async function request(params: URLSearchParams) {
  const response = await fetch("/api/media?" + params);
  const data = await response.json().catch(() => null);
  return { response, data };
}

export async function searchMedia(
  query: string,
  category: SearchCategory = "all",
): Promise<MediaItem[]> {
  const { response, data } = await request(
    new URLSearchParams({ query, category }),
  );
  if (!response.ok)
    throw new Error(data?.error || "Media is unavailable. Please try again.");
  // Defensive: a cached or proxied response must never crash a page.
  return Array.isArray(data) ? data : [];
}

export async function getMediaDetails(
  type: string,
  id: string,
): Promise<MediaItem | null> {
  const { response, data } = await request(new URLSearchParams({ type, id }));
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(data?.error || "Media is unavailable. Please try again.");
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as MediaItem)
    : null;
}
