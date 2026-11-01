import { createHash } from "node:crypto";
import { getMediaDetails } from "../media-provider";
import {
  getTmdbReference,
  type MediaItem,
  type MediaType,
} from "../media-model";
import { normalizeRating } from "../ratings";
import { RecommendationMemo, ACTIVITY_CACHE_TTL } from "./cache";
import {
  RECOMMENDATION_TYPES,
  getCandidateId,
  type RecommendationActivity,
} from "./model";
import {
  UserActivityFirestore,
  type ActivityDocument,
} from "./server-firestore";

const activityMemo = new RecommendationMemo<ActivitySnapshot>(100);
const metadataMemo = new RecommendationMemo<MediaItem | null>(500);
const fields = [
  "mediaId",
  "mediaItemId",
  "mediaType",
  "source",
  "sourceMediaType",
  "sourceId",
  "title",
  "genres",
  "posterUrl",
  "imageUrl",
  "status",
  "favorite",
  "rating",
  "ratingVersion",
  "updatedAt",
];
export const ACTIVITY_READ_LIMITS = {
  lists: 120,
  ratings: 120,
  reviews: 30,
  likes: 20,
  metadata: 20,
} as const;

export interface ActivitySnapshot {
  activities: RecommendationActivity[];
  signature: string;
}

export function validCandidateId(id: string) {
  return (
    id.length <= 500 &&
    /^(tmdb:(movie|tv):[0-9]+|rawg:game:[0-9]+|lastfm:music:.+)$/.test(id)
  );
}

/** Old documents need no destructive migration. Source identity deduplicates a
 * TV anime record with its canonical anime record before metadata is resolved. */
export function mediaFromRecord(
  record: Record<string, unknown>,
): MediaItem | null {
  const type = record.mediaType || record.type;
  const rawId = record.mediaItemId || record.mediaId || record.id;
  if (
    !RECOMMENDATION_TYPES.includes(type as MediaType) ||
    typeof rawId !== "string" ||
    !rawId ||
    rawId.length > 500
  )
    return null;
  const category = type as MediaType;
  const reference = ["movie", "tv", "anime"].includes(category)
    ? getTmdbReference(category, rawId)
    : null;
  const source = reference ? "tmdb" : category === "game" ? "rawg" : "lastfm";
  const sourceMediaType =
    category === "anime" &&
    record.source === "tmdb" &&
    ["movie", "tv"].includes(record.sourceMediaType as string)
      ? (record.sourceMediaType as "movie" | "tv")
      : reference?.sourceMediaType || (category === "game" ? "game" : "music");
  const sourceId =
    typeof record.sourceId === "string" && record.source === source
      ? record.sourceId
      : reference?.sourceId || rawId;
  const id =
    category === "anime" && sourceMediaType === "movie"
      ? "movie-" + sourceId
      : rawId;
  const media: MediaItem = {
    id,
    type: category,
    source,
    sourceMediaType,
    sourceId,
    title: typeof record.title === "string" ? record.title : "",
    description: "",
    imageUrl:
      typeof record.posterUrl === "string"
        ? record.posterUrl
        : typeof record.imageUrl === "string"
          ? record.imageUrl
          : "",
    genres: Array.isArray(record.genres)
      ? record.genres
          .filter((genre): genre is string => typeof genre === "string")
          .slice(0, 20)
      : [],
  };
  return validCandidateId(getCandidateId(media)) ? media : null;
}

type TimedActivity = RecommendationActivity & {
  updated: number;
  ratingUpdated: number;
  statusUpdated: number;
};
export function consolidateActivityDocuments(
  lists: ActivityDocument[],
  ratings: ActivityDocument[],
  reviews: ActivityDocument[],
  posts: ActivityDocument[],
): RecommendationActivity[] {
  const consolidated = new Map<string, TimedActivity>();
  function absorb(
    record: Record<string, unknown>,
    origin: "list" | "rating" | "review" | "like",
  ) {
    const media = mediaFromRecord(record);
    if (!media) return;
    const key = getCandidateId(media);
    const date =
      typeof record.updatedAt === "string" ? Date.parse(record.updatedAt) : 0;
    const updated = Number.isFinite(date) ? date : 0;
    const current = consolidated.get(key) || {
      media,
      updated: 0,
      ratingUpdated: -1,
      statusUpdated: -1,
    };
    if (updated >= current.updated) {
      current.media = media;
      current.updated = updated;
    }
    const rating10 = normalizeRating({
      rating: record.rating,
      ratingVersion: record.ratingVersion,
    });
    if (rating10 !== null && updated >= current.ratingUpdated) {
      current.rating10 = rating10;
      current.ratingUpdated = updated;
    }
    if (origin === "list" && updated >= current.statusUpdated) {
      current.status =
        typeof record.status === "string" ? record.status : undefined;
      current.favorite = record.favorite === true;
      current.statusUpdated = updated;
    }
    if (origin === "review") current.reviewed = true;
    if (origin === "like") current.likedContent = true;
    consolidated.set(key, current);
  }
  lists.forEach((record) => absorb(record, "list"));
  ratings.forEach((record) => absorb(record, "rating"));
  reviews.forEach((record) => absorb(record, "review"));
  for (const post of posts) {
    if (Array.isArray(post.taggedMedia)) {
      for (const media of post.taggedMedia.slice(0, 5)) {
        if (media && typeof media === "object")
          absorb(media as Record<string, unknown>, "like");
      }
    }
  }
  return [...consolidated.values()]
    .sort((a, b) => b.updated - a.updated)
    .map(({ updated, ratingUpdated, statusUpdated, ...activity }) => activity);
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  transform: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await transform(items[index], index);
      }
    }),
  );
  return results;
}

export async function loadRecommendationActivity(
  uid: string,
  store: UserActivityFirestore,
  refresh = false,
  details: typeof getMediaDetails = getMediaDetails,
): Promise<ActivitySnapshot> {
  if (refresh) activityMemo.delete(uid);
  return activityMemo.getOrCreate(uid, ACTIVITY_CACHE_TTL, async () => {
    // Ordering excludes documents with no timestamp. A second bounded read
    // retains those legacy records without inventing dates or scanning history.
    async function recentAndLegacy(collectionId: string, limit: number) {
      const [recent, legacy] = await Promise.all([
        store.query("users/" + uid, collectionId, Math.floor(limit / 2), {
          orderBy: "updatedAt",
          fields,
        }),
        store.query("users/" + uid, collectionId, Math.ceil(limit / 2), {
          fields,
        }),
      ]);
      return [
        ...new Map(
          [...recent, ...legacy].map((record) => [record.documentId, record]),
        ).values(),
      ];
    }
    const [lists, ratings, reviews, likes] = await Promise.all([
      // New optional collections may be denied until the current rules reach
      // Firestore. Keep using any activity the signed-in user can still read.
      recentAndLegacy("mediaLists", ACTIVITY_READ_LIMITS.lists).catch(
        () => [],
      ),
      recentAndLegacy("ratings", ACTIVITY_READ_LIMITS.ratings).catch(
        () => [],
      ),
      store.query("", "reviews", ACTIVITY_READ_LIMITS.reviews, {
        where: {
          fieldFilter: {
            field: { fieldPath: "userId" },
            op: "EQUAL",
            value: { stringValue: uid },
          },
        },
        fields,
      }).catch(() => []),
      store.query("users/" + uid, "likes", ACTIVITY_READ_LIMITS.likes, {
        orderBy: "createdAt",
        fields: ["postId"],
      }).catch(() => []),
    ]);
    const postIds = likes.flatMap((like) =>
      typeof like.postId === "string" && /^[^/]{1,200}$/.test(like.postId)
        ? [like.postId]
        : [],
    );
    const posts = await store.readLikedPosts(uid, postIds).catch(() => []);
    const consolidated = consolidateActivityDocuments(
      lists,
      ratings,
      reviews,
      posts,
    );
    // Saved list/rating records usually already carry genres and artwork, so
    // only incomplete records are looked up — at most the 20 most recent.
    let lookups = 0;
    const needsLookup = consolidated.map(
      (activity) =>
        activity.media.type !== "music" &&
        (!activity.media.genres.length || !activity.media.imageUrl) &&
        lookups++ < ACTIVITY_READ_LIMITS.metadata,
    );
    const activities = await mapWithConcurrency(
      consolidated,
      6,
      async (activity, index) => {
        // Metadata is shared between users and capped. All loaded identities
        // still remain exclusions, even when no lookup is made.
        if (!needsLookup[index]) return activity;
        try {
          const media = await metadataMemo.getOrCreate(
            getCandidateId(activity.media),
            30 * 60 * 1000,
            () => details(activity.media.type, activity.media.id),
          );
          return media ? { ...activity, media } : activity;
        } catch {
          // A provider outage must not prevent ratings and lists from shaping
          // recommendations; the saved media record is a safe fallback.
          return activity;
        }
      },
    );
    const signalData = activities.map((activity) => ({
      id: getCandidateId(activity.media),
      type: activity.media.type,
      genres: activity.media.genres,
      rating10: activity.rating10,
      status: activity.status,
      favorite: activity.favorite,
      reviewed: activity.reviewed,
      likedContent: activity.likedContent,
    }));
    return {
      activities,
      signature: createHash("sha256")
        .update(JSON.stringify(signalData))
        .digest("hex"),
    };
  });
}
