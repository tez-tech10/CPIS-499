import { createHash } from "node:crypto";
import { getMediaDetails } from "../media-provider";
import type { MediaItem, MediaType } from "../media-model";
import {
  loadRecommendationActivity,
  mapWithConcurrency,
  validCandidateId,
  type ActivitySnapshot,
} from "./activity";
import {
  RecommendationMemo,
  RECOMMENDATION_CACHE_TTL,
  snapshotMedia,
  validateMediaSnapshot,
  validateRecommendationCache,
  type StoredRecommendationCache,
} from "./cache";
import { generateCandidates } from "./candidates";
import { buildPreferenceProfile } from "./preferences";
import { rankCandidates } from "./scoring";
import {
  getCandidateId,
  RECOMMENDATION_LIMITS,
  RECOMMENDATION_TYPES,
  type CategoryPreference,
  type RecommendationCandidate,
  type PreferenceProfile,
  type ScoredCandidate,
} from "./model";
import { UserActivityFirestore } from "./server-firestore";
import type {
  RecommendationPreferences,
  RecommendationResponse,
} from "./client";
import { normalizeRecommendationPreferences } from "./client";
import {
  getAiConfiguration,
  rerankRecommendationsWithAi,
  type AiRerankingResult,
} from "./ai";

/** When AI is configured but failed, the deterministic ranking is still saved,
 * and AI is retried at most this often (instead of on every visit). */
export const AI_RETRY_MS = 30 * 60 * 1000;

type RecommendationStore = Pick<UserActivityFirestore, "get" | "setPrivate">;
interface Ranking {
  categories: { type: MediaType; items: ScoredCandidate[]; mode: string }[];
  generatedAt: string;
  engine: "deterministic" | "ai";
}
export interface RecommendationServiceDependencies {
  store?: (token: string) => RecommendationStore;
  activity?: (
    uid: string,
    store: RecommendationStore,
    refresh: boolean,
  ) => Promise<ActivitySnapshot>;
  candidates?: (
    type: MediaType,
    preferences: CategoryPreference,
  ) => Promise<RecommendationCandidate[]>;
  details?: (type: string, id: string) => Promise<MediaItem | null>;
  rerank?: (
    candidates: ScoredCandidate[],
    profile: PreferenceProfile,
  ) => Promise<AiRerankingResult>;
  now?: () => number;
}

export function recommendationSignature(
  activitySignature: string,
  preferences: RecommendationPreferences,
) {
  // Dismissals filter a cached ranking immediately without another AI request.
  const ai = preferences.aiEnabled ? getAiConfiguration() : null;
  return createHash("sha256")
    .update(
      JSON.stringify({
        version: 3,
        activitySignature,
        interests: preferences.interests,
        aiEnabled: preferences.aiEnabled,
        // Provider/model changes invalidate old results without hashing secrets.
        aiProvider: ai?.provider ?? null,
        aiModel: ai?.model ?? null,
        aiConfigured: !!ai?.apiKey,
      }),
    )
    .digest("hex");
}

export function createRecommendationService(
  dependencies: RecommendationServiceDependencies = {},
) {
  const now = dependencies.now ?? Date.now;
  const rankings = new RecommendationMemo<Ranking>(100, now);
  const refreshCooldowns = new RecommendationMemo<boolean>(100, now);
  const metadata = new RecommendationMemo<MediaItem | null>(500, now);
  const createStore =
    dependencies.store ?? ((token) => new UserActivityFirestore(token));
  const loadActivity =
    dependencies.activity ??
    ((uid, store, refresh) =>
      loadRecommendationActivity(uid, store as UserActivityFirestore, refresh));
  const loadCandidates = dependencies.candidates ?? generateCandidates;
  const details = dependencies.details ?? getMediaDetails;
  const rerank = dependencies.rerank ?? rerankRecommendationsWithAi;

  async function hydrate(candidateId: string): Promise<MediaItem | null> {
    if (!validCandidateId(candidateId)) return null;
    return metadata.getOrCreate(
      candidateId,
      RECOMMENDATION_LIMITS.providerCacheMs,
      async () => {
        const [provider, sourceType, ...sourceParts] = candidateId.split(":");
        const sourceId = sourceParts.join(":");
        const type =
          provider === "rawg"
            ? "game"
            : provider === "lastfm"
              ? "music"
              : sourceType;
        if (type === "music") return null;
        const media = await details(type, sourceId);
        return media && getCandidateId(media) === candidateId ? media : null;
      },
    );
  }

  function filtered(ranking: Ranking, profile: PreferenceProfile): Ranking {
    const excluded = new Set(profile.excludedIds);
    return {
      ...ranking,
      categories: ranking.categories.map((category) => ({
        ...category,
        items: category.items.filter((item) => !excluded.has(item.candidateId)),
      })),
    };
  }
  function needsRefill(ranking: Ranking, profile: PreferenceProfile) {
    const current = filtered(ranking, profile);
    // Small or unavailable provider pools remain cached too. Regenerate only
    // when exclusions actually depleted a previously useful category.
    return ranking.categories.some(
      (category, index) =>
        category.items.length >= 4 &&
        current.categories[index].items.length < 4,
    );
  }
  async function restore(
    record: unknown,
    signature: string,
  ): Promise<Ranking | null> {
    const cache = validateRecommendationCache(record, signature, now());
    if (!cache?.items.length) return null;
    // Prefer the saved display snapshot (no network). Only items without a
    // valid snapshot, e.g. from older caches, are fetched from the provider.
    const hydrated = await mapWithConcurrency(cache.items, 6, async (item) => {
      const media =
        validateMediaSnapshot(item.media, item.candidateId) ??
        (await hydrate(item.candidateId));
      const { candidateId, score, reason } = item;
      return media ? { candidateId, score, reason, media } : null;
    });
    const items = hydrated.filter(
      (item): item is ScoredCandidate => item !== null,
    );
    // A temporary provider failure must not replace a complete saved ranking
    // with an empty or incomplete result for the rest of its six-hour lifetime.
    if (items.length !== cache.items.length) return null;
    return {
      generatedAt: cache.generatedAt,
      engine: cache.engine,
      categories: RECOMMENDATION_TYPES.flatMap((type) => {
        const categoryItems = items.filter((item) => item.media.type === type);
        return categoryItems.length
          ? [
              {
                type,
                mode: cache.modes[type] || "popular",
                items: categoryItems,
              },
            ]
          : [];
      }),
    };
  }
  function persisted(
    ranking: Ranking,
    signature: string,
  ): StoredRecommendationCache {
    // Four working provider categories fit six IDs each in the 25-item document.
    const perCategory = Math.max(
      1,
      Math.floor(25 / Math.max(1, ranking.categories.length)),
    );
    return {
      signature,
      generatedAt: ranking.generatedAt,
      engine: ranking.engine,
      items: ranking.categories
        .flatMap((category) =>
          category.items
            .slice(0, perCategory)
            .map(({ candidateId, score, reason, media }) => ({
              candidateId,
              score,
              reason,
              media: snapshotMedia(media),
            })),
        )
        .slice(0, 25),
      modes: Object.fromEntries(
        ranking.categories.map((category) => [category.type, category.mode]),
      ),
    };
  }

  return async function getRecommendations(
    uid: string,
    token: string,
    refresh = false,
    refreshActivity = false,
  ): Promise<RecommendationResponse> {
    const store = createStore(token);
    // Always fresh: a new dismissal or edited onboarding selection takes effect
    // even while the larger activity snapshot is cached for five minutes.
    const preferences = normalizeRecommendationPreferences(
      // Preferences are optional. If a deployed ruleset does not know this
      // private document yet, safe defaults still allow recommendations from
      // the user's readable ratings and lists.
      await store
        .get("users/" + uid + "/private/recommendations")
        .catch(() => null),
    );
    const forceActivity =
      refresh && (refreshActivity || refreshCooldowns.get(uid) !== true);
    if (forceActivity) refreshCooldowns.set(uid, true, 60 * 1000);
    const activity = await loadActivity(uid, store, forceActivity);
    const profile = buildPreferenceProfile(
      activity.activities,
      preferences.interests,
      preferences.dismissedIds,
    );
    const signature = recommendationSignature(activity.signature, preferences);
    const aiWanted = preferences.aiEnabled && !!getAiConfiguration()?.apiKey;
    const key = uid + ":" + signature;
    let ranking = rankings.get(key);
    if (!ranking) {
      // Persistence is an optional optimization. Unavailable or old cache rules
      // must not prevent deterministic recommendations from being generated.
      const cache = await store
        .get("users/" + uid + "/private/recommendationCache")
        .catch(() => null);
      ranking = (await restore(cache, signature)) ?? undefined;
      if (ranking && aiWanted && ranking.engine !== "ai" &&
        now() - Date.parse(ranking.generatedAt) >= AI_RETRY_MS)
        ranking = undefined; // time to give AI another try
      if (ranking)
        rankings.set(
          key,
          ranking,
          Math.max(
            1,
            RECOMMENDATION_CACHE_TTL -
              (now() - Date.parse(ranking.generatedAt)),
          ),
        );
    }
    if (!ranking || needsRefill(ranking, profile)) {
      // In-flight work is keyed by both UID and preference signature. It never
      // shares a private profile or a Firestore token between different users.
      ranking = await rankings.getOrCreate(
        key + ":generate",
        RECOMMENDATION_CACHE_TTL,
        async () => {
          const settled = await Promise.allSettled(
            RECOMMENDATION_TYPES.filter((type) => type !== "music").map(
              async (type) => ({
                type,
                mode: profile.categories[type].mode,
                items: rankCandidates(
                  await loadCandidates(type, profile.categories[type]),
                  profile,
                  type,
                ),
              }),
            ),
          );
          const categories = settled.flatMap((result) =>
            result.status === "fulfilled" && result.value.items.length
              ? [result.value]
              : [],
          );
          let engine: Ranking["engine"] = "deterministic";
          if (preferences.aiEnabled && categories.length) {
            const perCategory = Math.max(1, Math.floor(24 / categories.length));
            const shortlist = categories.flatMap((category) =>
              category.items.slice(0, perCategory),
            );
            const reordered = await rerank(shortlist, profile).catch(() => ({
              items: shortlist,
              usedAi: false,
            }));
            if (reordered.usedAi) {
              engine = "ai";
              for (const category of categories) {
                const selected = reordered.items.filter(
                  (item) => item.media.type === category.type,
                );
                const ids = new Set(selected.map((item) => item.candidateId));
                category.items = [
                  ...selected,
                  ...category.items.filter(
                    (item) => !ids.has(item.candidateId),
                  ),
                ];
              }
            }
          }
          return {
            categories,
            generatedAt: new Date(now()).toISOString(),
            engine,
          };
        },
      );
      // Save every complete ranking, including the deterministic fallback when
      // AI is unavailable. Not saving it meant every visit recomputed the whole
      // pipeline (8-16 s). AI is tried again when activity or settings change.
      const completeRanking = ranking.categories.length === 4;
      const aiFailed = aiWanted && ranking.engine !== "ai";
      const ttl = !completeRanking
        ? 5 * 60 * 1000
        : aiFailed
          ? AI_RETRY_MS
          : RECOMMENDATION_CACHE_TTL;
      rankings.set(key, ranking, ttl);
      rankings.delete(key + ":generate");
      if (completeRanking)
        await store
          .setPrivate(uid, "recommendationCache", {
            ...persisted(ranking, signature),
          })
          .catch(() => undefined);
    }
    const response = filtered(ranking, profile);
    return {
      ...response,
      categories: response.categories.map((category) => ({
        ...category,
        items: category.items.slice(
          0,
          RECOMMENDATION_LIMITS.resultsPerCategory,
        ),
      })),
      preferences,
    };
  };
}

export const getRecommendations = createRecommendationService();
