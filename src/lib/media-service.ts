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
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "Media is unavailable. Please try again.");
  return data;
}
export async function searchMedia(
  query: string,
  category: SearchCategory = "all",
): Promise<MediaItem[]> {
  return request(new URLSearchParams({ query, category }));
}
export async function getMediaDetails(
  type: string,
  id: string,
): Promise<MediaItem | null> {
  return request(new URLSearchParams({ type, id }));
}
