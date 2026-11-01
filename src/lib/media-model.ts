export type MediaType = "movie" | "tv" | "anime" | "game" | "music";
export const mediaLabels: Record<MediaType, string> = {
  movie: "Movies",
  tv: "TV Shows",
  anime: "Anime",
  game: "Games",
  music: "Music",
};
export const statuses = [
  "plan_to",
  "consuming",
  "completed",
  "on_hold",
  "dropped",
] as const;
export type MediaStatus = (typeof statuses)[number];

export interface MediaSource {
  /** "lastfm" remains for titles saved before music moved to iTunes. */
  source: "tmdb" | "rawg" | "lastfm" | "itunes";
  sourceMediaType: "movie" | "tv" | "game" | "music";
  sourceId: string;
}
export interface MediaItem extends MediaSource {
  id: string;
  title: string;
  // YML domain category; never use this directly as a provider endpoint.
  type: MediaType;
  description: string;
  imageUrl: string;
  year?: number;
  genres: string[];
  genreIds?: number[];
  externalRating?: number;
  externalRatingCount?: number;
  popularity?: number;
  releaseDate?: string;
}
export interface TmdbMedia {
  id: number | string;
  media_type?: "movie" | "tv";
  original_language?: string;
  origin_country?: string[];
  genre_ids?: number[];
  genres?: { id: number; name?: string }[];
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
}
// English genre IDs verified against TMDB's genre lists; details may supply names directly.
export const TMDB_GENRES: Record<number, string> = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
  99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
  27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Science Fiction",
  10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western",
  10759: "Action & Adventure", 10762: "Kids", 10763: "News", 10764: "Reality",
  10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk", 10768: "War & Politics",
};
export function normalizeTmdbType(
  item: Omit<TmdbMedia, "id">,
  fallback: "movie" | "tv" = "tv",
): MediaType {
  // Animation AND Japanese language/origin: neither Western animation nor
  // Japanese live action qualifies from one signal alone. No title guessing.
  const animated =
    item.genre_ids?.includes(16) ||
    item.genres?.some((genre) => genre.id === 16);
  if (
    animated &&
    (item.original_language === "ja" || item.origin_country?.includes("JP"))
  )
    return "anime";
  return item.media_type || fallback;
}
export function normalizeTmdbMedia(
  item: TmdbMedia,
  fallback: "movie" | "tv" = "tv",
): MediaItem {
  const sourceMediaType = item.media_type || fallback;
  const type = normalizeTmdbType(item, sourceMediaType);
  return {
    // Preserve existing anime-film links and avoid collisions with TV IDs.
    id:
      type === "anime" && sourceMediaType === "movie"
        ? "movie-" + item.id
        : String(item.id),
    type,
    source: "tmdb",
    sourceMediaType,
    sourceId: String(item.id),
    title: item.title || item.name || "Untitled",
    description: item.overview || "",
    imageUrl: item.poster_path
      ? "https://image.tmdb.org/t/p/w500" + item.poster_path
      : "",
    year: parseInt(item.release_date || item.first_air_date || "") || undefined,
    genres: item.genres?.flatMap(genre => genre.name ? [genre.name] : TMDB_GENRES[genre.id] ? [TMDB_GENRES[genre.id]] : []) || (item.genre_ids || []).flatMap(id => TMDB_GENRES[id] ? [TMDB_GENRES[id]] : []),
    genreIds: item.genre_ids || item.genres?.map(genre => genre.id) || [],
    externalRating: item.vote_average,
    externalRatingCount: item.vote_count,
    popularity: item.popularity,
    releaseDate: item.release_date || item.first_air_date,
  };
}
export function getTmdbReference(type: string, id: string) {
  if (!["movie", "tv", "anime"].includes(type))
    throw new Error("Not a TMDB category");
  return {
    sourceMediaType: (type === "movie" ||
    (type === "anime" && id.startsWith("movie-"))
      ? "movie"
      : "tv") as "movie" | "tv",
    sourceId: id.replace(/^movie-/, ""),
  };
}
export function mediaSourceFields(media: MediaSource): MediaSource {
  return {
    source: media.source,
    sourceMediaType: media.sourceMediaType,
    sourceId: media.sourceId,
  };
}
export function getMediaKeys(media: Pick<MediaItem, "id" | "type">): string[] {
  const keys = [media.type + "_" + media.id];
  // Only normalized anime gets a legacy alias. Western TV never gets an anime alias.
  if (media.type === "anime") {
    const ref = getTmdbReference(media.type, media.id);
    keys.push(ref.sourceMediaType + "_" + ref.sourceId);
  }
  return keys;
}
export interface StoredMediaRecord extends Partial<MediaSource> {
  id?: string;
  mediaItemId?: string;
  mediaId?: string;
  mediaType?: string;
  type?: MediaType;
}
export function storedMediaKey(record: StoredMediaRecord) {
  return (
    (record.mediaType || record.type) +
    "_" +
    (record.mediaItemId || record.mediaId || record.id)
  );
}
export function normalizeStoredMedia<T extends StoredMediaRecord>(
  record: T,
  media: MediaItem,
): T {
  // Preserve document IDs, timestamps, status, favorites, ratings and history.
  return {
    ...record,
    ...mediaSourceFields(media),
    ...(record.type
      ? { type: media.type, id: media.id }
      : { mediaType: media.type }),
    ...(record.mediaItemId ? { mediaItemId: media.id } : {}),
    ...(record.mediaId ? { mediaId: media.id } : {}),
  };
}

export function normalizeStatus(status: string): string {
  const value = status.toLowerCase().replace(/[\s-]/g, "_");
  const aliases: Record<string, string> = {
    watched: "completed",
    played: "completed",
    listening: "consuming",
    watching: "consuming",
    playing: "consuming",
    planned: "plan_to",
    backlog: "plan_to",
    want_to_watch: "plan_to",
    want_to_play: "plan_to",
    want_to_listen: "plan_to",
    onhold: "on_hold",
  };
  return aliases[value] || value;
}

export function statusLabel(status: string, type = "all") {
  if (status === "all") return "All statuses";
  if (status === "plan_to") return "Planned";
  if (status === "consuming")
    return type === "game"
      ? "Playing"
      : type === "music"
        ? "Listening"
        : type === "all"
          ? "In progress"
          : "Watching";
  if (status === "completed") return type === "movie" ? "Watched" : "Completed";
  return status === "on_hold" ? "On hold" : "Dropped";
}

export function filterLibrary<
  T extends { mediaType: string; status: string; favorite?: boolean },
>(items: T[], mediaType: string, status: string) {
  return items.filter(
    (item) =>
      (mediaType === "all" || item.mediaType === mediaType) &&
      (status === "all" ||
        (status === "favorites"
          ? item.favorite === true
          : normalizeStatus(item.status) === normalizeStatus(status))),
  );
}

export function canReadLikes(
  ownerId: string,
  viewerId?: string,
  showLikesPublicly = true,
) {
  return ownerId === viewerId || showLikesPublicly;
}

// Queries order newest first; retain the latest record for each stable media identity.
export function uniqueLibraryItems<
  T extends { mediaType: string; mediaItemId: string },
>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.mediaType + "_" + item.mediaItemId;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
