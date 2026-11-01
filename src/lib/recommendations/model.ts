import type { MediaItem, MediaType } from "../media-model";

export const RECOMMENDATION_TYPES: MediaType[] = [
  "movie",
  "tv",
  "anime",
  "game",
  "music",
];

// These choices are real TMDB/RAWG genres, verified against their genre endpoints.
export const RECOMMENDATION_GENRES: Record<MediaType, readonly string[]> = {
  movie: [
    "Action",
    "Adventure",
    "Comedy",
    "Crime",
    "Documentary",
    "Drama",
    "Fantasy",
    "Horror",
    "Mystery",
    "Romance",
    "Science Fiction",
    "Thriller",
  ],
  tv: [
    "Action & Adventure",
    "Animation",
    "Comedy",
    "Crime",
    "Documentary",
    "Drama",
    "Family",
    "Kids",
    "Mystery",
    "News",
    "Reality",
    "Sci-Fi & Fantasy",
    "Soap",
    "Talk",
    "War & Politics",
    "Western",
  ],
  anime: [
    "Action & Adventure",
    "Comedy",
    "Crime",
    "Documentary",
    "Drama",
    "Family",
    "History",
    "Horror",
    "Kids",
    "Music",
    "Mystery",
    "News",
    "Reality",
    "Romance",
    "Sci-Fi & Fantasy",
    "Soap",
    "Talk",
    "Thriller",
    "TV Movie",
    "War & Politics",
    "Western",
  ],
  game: [
    "Action",
    "Adventure",
    "RPG",
    "Strategy",
    "Shooter",
    "Casual",
    "Simulation",
    "Puzzle",
    "Arcade",
    "Platformer",
    "Massively Multiplayer",
    "Racing",
    "Sports",
    "Fighting",
    "Family",
    "Board Games",
    "Card",
    "Educational",
    "Indie",
  ],
  // Last.fm is not enabled for recommendations: no invented music taxonomy.
  music: [],
};

export const RECOMMENDATION_LIMITS = {
  activitiesPerCategory: 60,
  candidatesPerCategory: 60,
  shortlistPerCategory: 20,
  resultsPerCategory: 8,
  providerCacheMs: 30 * 60 * 1000,
  providerCacheEntries: 100,
} as const;

// Ratings outweigh completion assumptions. Each title is capped before combining
// genre evidence, so a favorite/completed/10-rated title cannot grow without bound.
export const RECOMMENDATION_WEIGHTS = {
  ratingVeryPositive: 5,
  ratingPositive: 3,
  ratingNegative: -3,
  ratingVeryNegative: -5,
  favorite: 4,
  completed: 1.5,
  consuming: 1,
  planned: 0.5,
  onHold: 0.2,
  dropped: -3,
  reviewed: 0.35,
  likedContent: 0.25,
  onboarding: 3,
  maxTitleSignal: 6,
  maxGenreSignal: 10,
  preferenceMatch: 6,
  quality: 12,
  popularity: 3,
  freshness: 2,
  plannedCandidate: 1,
  minimumRatingEvidence: 100,
  popularityCeiling: 2000,
  freshnessYears: 10,
} as const;

export interface RecommendationActivity {
  media: MediaItem;
  rating10?: number;
  favorite?: boolean;
  status?: string;
  reviewed?: boolean;
  likedContent?: boolean;
}
export type OnboardingInterests = Partial<Record<MediaType, string[]>>;
export type RecommendationMode =
  | "popular"
  | "onboarding"
  | "learning"
  | "personalized";
export interface CategoryPreference {
  genreWeights: Record<string, number>;
  genreLabels: Record<string, string>;
  interactionCount: number;
  behaviorWeight: number;
  onboardingWeight: number;
  mode: RecommendationMode;
  plannedIds: string[];
}
export interface PreferenceProfile {
  categories: Record<MediaType, CategoryPreference>;
  excludedIds: string[];
}
export interface RecommendationCandidate extends MediaItem {
  candidateId: string;
}
export interface ScoredCandidate {
  candidateId: string;
  media: MediaItem;
  score: number;
  reason: string;
}

export function getCandidateId(
  media: Pick<MediaItem, "source" | "sourceMediaType" | "sourceId">,
) {
  return `${media.source}:${media.sourceMediaType}:${media.sourceId}`;
}

/** Candidates must retain the provider identity needed to open the same real
 * title. Anime is a YML category; its underlying TMDB identity stays movie/TV. */
export function hasValidProviderIdentity(media: MediaItem) {
  if (
    typeof media.sourceId !== "string" ||
    !media.sourceId ||
    media.sourceId.length > 500
  )
    return false;
  if (media.source === "tmdb") {
    if (
      !/^[0-9]+$/.test(media.sourceId) ||
      !["movie", "tv"].includes(media.sourceMediaType)
    )
      return false;
    if (media.type !== "anime" && media.type !== media.sourceMediaType)
      return false;
    const expectedId =
      media.type === "anime" && media.sourceMediaType === "movie"
        ? "movie-" + media.sourceId
        : media.sourceId;
    return media.id === expectedId;
  }
  if (media.source === "rawg")
    return (
      media.type === "game" &&
      media.sourceMediaType === "game" &&
      /^[0-9]+$/.test(media.sourceId) &&
      media.id === media.sourceId
    );
  return (
    media.source === "lastfm" &&
    media.type === "music" &&
    media.sourceMediaType === "music" &&
    media.id === media.sourceId
  );
}

export function getGenreKey(genre: string, category: MediaType) {
  const key = genre
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  // Anime films and series use different TMDB genre lists. Align the compatible
  // film genres with TV's combined genres without sharing evidence with TV.
  if (category === "anime") {
    if (["action", "adventure", "action adventure"].includes(key))
      return "action adventure";
    if (["science fiction", "fantasy", "sci fi fantasy"].includes(key))
      return "sci fi fantasy";
    if (["war", "war politics"].includes(key)) return "war politics";
  }
  return key;
}

export function genreLabel(key: string, fallback: string, category: MediaType) {
  return (
    RECOMMENDATION_GENRES[category].find(
      (genre) => getGenreKey(genre, category) === key,
    ) || fallback
  );
}
