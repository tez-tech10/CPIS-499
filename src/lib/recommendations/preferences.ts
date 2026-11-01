import { normalizeStatus, type MediaType } from "../media-model";
import {
  RECOMMENDATION_LIMITS,
  RECOMMENDATION_TYPES,
  RECOMMENDATION_WEIGHTS as W,
  getCandidateId,
  getGenreKey,
  genreLabel,
  type CategoryPreference,
  type OnboardingInterests,
  type PreferenceProfile,
  type RecommendationActivity,
} from "./model";

const clamp = (value: number, limit: number) =>
  Math.max(-limit, Math.min(limit, value));

export function ratingPreferenceSignal(rating10?: number) {
  if (!Number.isFinite(rating10) || rating10! < 1 || rating10! > 10)
    return undefined;
  if (rating10! <= 2) return W.ratingVeryNegative;
  if (rating10! <= 4) return W.ratingNegative;
  if (rating10! <= 6) return 0;
  if (rating10! <= 8) return W.ratingPositive;
  return W.ratingVeryPositive;
}

export function activityPreferenceSignal(activity: RecommendationActivity) {
  const rating = ratingPreferenceSignal(activity.rating10);
  const status = normalizeStatus(activity.status || "");
  // Explicit dislike wins over completion, favorites, reviews and liked posts.
  if (rating !== undefined && rating < 0)
    return clamp(
      rating + (status === "dropped" ? W.dropped : 0),
      W.maxTitleSignal,
    );
  // A stale favorite must not turn a title the user dropped into positive
  // evidence. Dropping is direct feedback even if an older rating was high.
  if (status === "dropped") return W.dropped;
  let signal = rating || 0;
  if (activity.favorite) signal += W.favorite;
  if (status === "completed" && rating === undefined) signal += W.completed;
  else if (status === "consuming") signal += W.consuming;
  else if (status === "plan_to") signal += W.planned;
  else if (status === "on_hold") signal += W.onHold;
  if (activity.reviewed) signal += W.reviewed;
  if (activity.likedContent) signal += W.likedContent;
  return clamp(signal, W.maxTitleSignal);
}

export function personalizationProgress(interactionCount: number) {
  if (!interactionCount) return { behaviorWeight: 0, onboardingWeight: 1 };
  if (interactionCount < 5)
    return { behaviorWeight: 0.5, onboardingWeight: 0.75 };
  if (interactionCount < 15)
    return { behaviorWeight: 0.85, onboardingWeight: 0.3 };
  return { behaviorWeight: 1, onboardingWeight: 0.1 };
}

function mergeActivities(activities: RecommendationActivity[]) {
  const byId = new Map<string, RecommendationActivity>();
  for (const activity of activities) {
    const id = getCandidateId(activity.media);
    const previous = byId.get(id);
    if (!previous) byId.set(id, { ...activity });
    else
      byId.set(id, {
        ...previous,
        rating10: previous.rating10 ?? activity.rating10,
        status: previous.status ?? activity.status,
        favorite: previous.favorite ?? activity.favorite,
        reviewed: previous.reviewed || activity.reviewed,
        likedContent: previous.likedContent || activity.likedContent,
      });
  }
  return [...byId.values()];
}

export function buildPreferenceProfile(
  activities: RecommendationActivity[],
  onboarding: OnboardingInterests = {},
  dismissedIds: string[] = [],
): PreferenceProfile {
  const merged = mergeActivities(activities);
  const excluded = new Set(dismissedIds);
  for (const activity of merged) {
    const status = normalizeStatus(activity.status || "");
    if (
      ["completed", "dropped", "consuming"].includes(status) ||
      ratingPreferenceSignal(activity.rating10) !== undefined ||
      activity.favorite
    )
      excluded.add(getCandidateId(activity.media));
  }
  const categories = {} as Record<MediaType, CategoryPreference>;
  for (const category of RECOMMENDATION_TYPES) {
    const selected = merged
      .filter((activity) => activity.media.type === category)
      .slice(0, RECOMMENDATION_LIMITS.activitiesPerCategory);
    const meaningful = selected.filter(
      (activity) => activityPreferenceSignal(activity) !== 0,
    );
    const progress = personalizationProgress(meaningful.length);
    const totals: Record<string, number> = {};
    const observations: Record<string, number> = {};
    const genreLabels: Record<string, string> = {};
    for (const activity of meaningful) {
      const genres = [
        ...new Set(
          activity.media.genres.map((genre) => getGenreKey(genre, category)),
        ),
      ].filter((key) => key && !(category === "anime" && key === "animation"));
      for (const key of genres) {
        const original =
          activity.media.genres.find(
            (genre) => getGenreKey(genre, category) === key,
          ) || key;
        genreLabels[key] = genreLabel(key, original, category);
        totals[key] =
          (totals[key] || 0) +
          activityPreferenceSignal(activity) / genres.length;
        observations[key] = (observations[key] || 0) + 1;
      }
    }
    const genreWeights: Record<string, number> = {};
    for (const key of Object.keys(totals)) {
      // More repeated evidence strengthens confidence, with a bounded influence.
      genreWeights[key] =
        clamp(totals[key] / Math.sqrt(observations[key]), W.maxGenreSignal) *
        progress.behaviorWeight;
    }
    for (const genre of new Set(onboarding[category] || [])) {
      const key = getGenreKey(genre, category);
      if (!key || (category === "anime" && key === "animation")) continue;
      genreLabels[key] = genreLabel(key, genre, category);
      // Initial choices cannot erase strong negative behavior about a genre.
      const initial = W.onboarding * progress.onboardingWeight;
      genreWeights[key] =
        genreWeights[key] < 0
          ? Math.min(0, genreWeights[key] + initial * 0.25)
          : clamp((genreWeights[key] || 0) + initial, W.maxGenreSignal);
    }
    const hasPreferences = Object.values(genreWeights).some(
      (weight) => weight !== 0,
    );
    categories[category] = {
      genreWeights,
      genreLabels,
      interactionCount: meaningful.length,
      ...progress,
      mode: !hasPreferences
        ? "popular"
        : !meaningful.length
          ? "onboarding"
          : meaningful.length < 5
            ? "learning"
            : "personalized",
      plannedIds: selected
        .filter(
          (activity) => normalizeStatus(activity.status || "") === "plan_to",
        )
        .map((activity) => getCandidateId(activity.media)),
    };
  }
  return { categories, excludedIds: [...excluded] };
}
