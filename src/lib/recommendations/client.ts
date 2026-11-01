import type { MediaItem, MediaType } from "../media-model";
import { RECOMMENDATION_GENRES, RECOMMENDATION_TYPES } from "./model";

export interface RecommendationPreferences {
  interests: Partial<Record<MediaType, string[]>>;
  onboardingComplete: boolean;
  dismissedIds: string[];
  aiEnabled: boolean;
}

/** Keep Firestore preference writes within the private document's rules. */
export function normalizeRecommendationPreferences(
  record: Record<string, unknown> | null | undefined,
): RecommendationPreferences {
  const interests: RecommendationPreferences["interests"] = {};
  const storedInterests = record?.interests;

  if (
    storedInterests &&
    typeof storedInterests === "object" &&
    !Array.isArray(storedInterests)
  ) {
    for (const category of RECOMMENDATION_TYPES) {
      const values = (storedInterests as Record<string, unknown>)[category];
      if (Array.isArray(values)) {
        const genres = [
          ...new Set(
            values.filter(
              (value): value is string =>
                typeof value === "string" &&
                RECOMMENDATION_GENRES[category].includes(value),
            ),
          ),
        ].slice(0, 8);
        if (genres.length) interests[category] = genres;
      }
    }
  }

  const storedDismissals = record?.dismissedIds;
  const dismissedIds = Array.isArray(storedDismissals)
    ? [
        ...new Set(
          storedDismissals.filter(
            (id): id is string =>
              typeof id === "string" &&
              id.length <= 500 &&
              /^(tmdb:(movie|tv):[0-9]+|rawg:game:[0-9]+|lastfm:music:.+)$/.test(
                id,
              ),
          ),
        ),
      ].slice(-200)
    : [];

  return {
    interests,
    onboardingComplete: record?.onboardingComplete === true,
    dismissedIds,
    aiEnabled: record?.aiEnabled === true,
  };
}

export interface RecommendationResult {
  candidateId: string;
  media: MediaItem;
  score: number;
  reason: string;
}
export interface RecommendationResponse {
  categories: {
    type: MediaType;
    items: RecommendationResult[];
    mode: string;
  }[];
  generatedAt: string;
  engine: "deterministic" | "ai";
  preferences: RecommendationPreferences;
}
