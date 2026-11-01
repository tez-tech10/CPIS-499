import type { MediaItem } from "../media-model";

/** Small process-local cache. Pending work is shared, so repeated renders do not
 * duplicate Firestore, provider, or AI requests. No authentication token is kept. */
export class RecommendationMemo<T> {
  private entries = new Map<string, { value: T; expiresAt: number }>();
  private pending = new Map<string, Promise<T>>();

  constructor(
    private readonly maximum = 100,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttl: number) {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + ttl });
    while (this.entries.size > this.maximum) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  delete(key: string) {
    this.entries.delete(key);
  }

  async getOrCreate(
    key: string,
    ttl: number,
    create: () => Promise<T>,
  ): Promise<T> {
    const existing = this.get(key);
    if (existing !== undefined) return existing;
    const inflight = this.pending.get(key);
    if (inflight) return inflight;
    const work = create().then((value) => {
      this.set(key, value, ttl);
      return value;
    });
    this.pending.set(key, work);
    try {
      return await work;
    } finally {
      this.pending.delete(key);
    }
  }
}

export const RECOMMENDATION_CACHE_TTL = 6 * 60 * 60 * 1000;
export const ACTIVITY_CACHE_TTL = 5 * 60 * 1000;

export interface StoredRecommendationCache {
  signature: string;
  generatedAt: string;
  engine: "deterministic" | "ai";
  items: {
    candidateId: string;
    score: number;
    reason: string;
    /** Display snapshot so a saved ranking can be shown without re-fetching
     * every title from TMDB/RAWG. Optional: older caches have none. */
    media?: MediaItem | null;
  }[];
  modes: Record<string, string>;
}

// Artwork may only come from the providers' own image servers.
const TRUSTED_IMAGE = /^https:\/\/(image\.tmdb\.org|media\.rawg\.io)\/[^\s"'<>]{1,400}$/;
const optionalNumber = (value: unknown, max: number) =>
  value === null || value === undefined
    ? undefined
    : typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max
      ? value
      : null;

/** Keep only the fields a recommendation card needs. */
export function snapshotMedia(media: MediaItem): MediaItem {
  return {
    id: media.id,
    type: media.type,
    source: media.source,
    sourceMediaType: media.sourceMediaType,
    sourceId: media.sourceId,
    title: media.title.slice(0, 200),
    description: "",
    imageUrl: media.imageUrl,
    year: media.year,
    genres: media.genres.slice(0, 12).map((genre) => genre.slice(0, 60)),
    externalRating: media.externalRating,
    externalRatingCount: media.externalRatingCount,
    popularity: media.popularity,
  };
}

/** The cache is written with the member's own token, so a snapshot is only
 * trusted if every field is well-formed, its identity matches the candidate ID
 * exactly, and its artwork comes from a provider image server. Anything else
 * returns null and the title is re-fetched from the provider instead. */
export function validateMediaSnapshot(
  value: unknown,
  candidateId: string,
): MediaItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const media = value as Record<string, unknown>;
  const year = optionalNumber(media.year, 3000);
  const externalRating = optionalNumber(media.externalRating, 10);
  const externalRatingCount = optionalNumber(media.externalRatingCount, 1e9);
  const popularity = optionalNumber(media.popularity, 1e9);
  if (
    typeof media.id !== "string" ||
    !["movie", "tv", "anime", "game"].includes(media.type as string) ||
    !["tmdb", "rawg"].includes(media.source as string) ||
    typeof media.sourceMediaType !== "string" ||
    typeof media.sourceId !== "string" ||
    `${media.source}:${media.sourceMediaType}:${media.sourceId}` !== candidateId ||
    typeof media.title !== "string" ||
    !media.title.trim() ||
    media.title.length > 200 ||
    /[\u0000-\u001f]/.test(media.title) ||
    typeof media.imageUrl !== "string" ||
    !TRUSTED_IMAGE.test(media.imageUrl) ||
    !Array.isArray(media.genres) ||
    media.genres.length > 12 ||
    media.genres.some((genre) => typeof genre !== "string" || genre.length > 60) ||
    [year, externalRating, externalRatingCount, popularity].includes(null)
  )
    return null;
  return {
    id: media.id,
    type: media.type as MediaItem["type"],
    source: media.source as MediaItem["source"],
    sourceMediaType: media.sourceMediaType as MediaItem["sourceMediaType"],
    sourceId: media.sourceId,
    title: media.title,
    description: "",
    imageUrl: media.imageUrl,
    genres: media.genres as string[],
    ...(year !== undefined ? { year: year as number } : {}),
    ...(externalRating !== undefined ? { externalRating: externalRating as number } : {}),
    ...(externalRatingCount !== undefined
      ? { externalRatingCount: externalRatingCount as number }
      : {}),
    ...(popularity !== undefined ? { popularity: popularity as number } : {}),
  };
}

/** The cache is private but still written with a user token. Validate its full
 * shape. Media snapshots are validated separately by validateMediaSnapshot. */
export function validateRecommendationCache(
  value: unknown,
  signature: string,
  now = Date.now(),
): StoredRecommendationCache | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).some(
      (key) =>
        ![
          "signature",
          "generatedAt",
          "engine",
          "items",
          "modes",
          "documentId",
        ].includes(key),
    ) ||
    record.signature !== signature ||
    signature.length > 128 ||
    typeof record.generatedAt !== "string" ||
    record.generatedAt.length > 32 ||
    !["deterministic", "ai"].includes(record.engine as string) ||
    !Array.isArray(record.items) ||
    record.items.length > 25 ||
    !record.modes ||
    typeof record.modes !== "object" ||
    Array.isArray(record.modes)
  )
    return null;
  const generated = Date.parse(record.generatedAt);
  if (
    !Number.isFinite(generated) ||
    generated > now + 60000 ||
    now - generated >= RECOMMENDATION_CACHE_TTL
  )
    return null;
  const modes = record.modes as Record<string, unknown>;
  if (
    Object.entries(modes).some(
      ([type, mode]) =>
        !["movie", "tv", "anime", "game", "music"].includes(type) ||
        !["popular", "onboarding", "learning", "personalized"].includes(
          mode as string,
        ),
    )
  )
    return null;
  const seen = new Set<string>();
  for (const entry of record.items) {
    if (
      !entry ||
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      Object.keys(entry).some(
        (key) => !["candidateId", "score", "reason", "media"].includes(key),
      ) ||
      typeof entry.candidateId !== "string" ||
      entry.candidateId.length > 500 ||
      !/^(tmdb:(movie|tv):[0-9]+|rawg:game:[0-9]+|lastfm:music:.+)$/.test(
        entry.candidateId,
      ) ||
      seen.has(entry.candidateId) ||
      typeof entry.score !== "number" ||
      !Number.isFinite(entry.score) ||
      Math.abs(entry.score) > 1000 ||
      typeof entry.reason !== "string" ||
      !entry.reason.trim() ||
      entry.reason.length > 240 ||
      /[\u0000-\u001f]/.test(entry.reason)
    )
      return null;
    seen.add(entry.candidateId);
  }
  return record as unknown as StoredRecommendationCache;
}
