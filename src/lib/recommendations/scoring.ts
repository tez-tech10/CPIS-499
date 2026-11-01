import type { MediaType } from "../media-model";
import {
  RECOMMENDATION_LIMITS,
  RECOMMENDATION_WEIGHTS as W,
  getCandidateId,
  getGenreKey,
  hasValidProviderIdentity,
  type CategoryPreference,
  type PreferenceProfile,
  type RecommendationCandidate,
  type ScoredCandidate,
} from "./model";

const finiteNumber = (value: number | undefined, fallback = 0) =>
  Number.isFinite(value) ? value! : fallback;

function candidateGenreMatches(
  candidate: RecommendationCandidate,
  preferences: CategoryPreference,
) {
  return [
    ...new Set(
      candidate.genres.map((genre) => getGenreKey(genre, candidate.type)),
    ),
  ]
    .filter(
      (key) => key && !(candidate.type === "anime" && key === "animation"),
    )
    .map((key) => ({
      key,
      weight: finiteNumber(preferences.genreWeights[key]),
    }));
}

export function calculateRecommendationScore(
  candidate: RecommendationCandidate,
  preferences: CategoryPreference,
  year = new Date().getUTCFullYear(),
) {
  const matches = candidateGenreMatches(candidate, preferences);
  const similarity = matches.length
    ? matches.reduce((sum, genre) => sum + genre.weight, 0) / matches.length
    : 0;
  const votes = Math.max(0, finiteNumber(candidate.externalRatingCount));
  const confidence = Math.min(1, votes / W.minimumRatingEvidence);
  const rating = Math.max(
    0,
    Math.min(10, finiteNumber(candidate.externalRating)),
  );
  const quality = (rating / 10) * confidence;
  const popularity = Math.min(
    1,
    Math.log1p(Math.max(0, finiteNumber(candidate.popularity))) /
      Math.log1p(W.popularityCeiling),
  );
  const releaseYear = finiteNumber(candidate.year);
  const age = releaseYear ? Math.max(0, year - releaseYear) : W.freshnessYears;
  const freshness = Math.max(0, 1 - age / W.freshnessYears);
  const planned = preferences.plannedIds.includes(candidate.candidateId)
    ? W.plannedCandidate
    : 0;
  return (
    Math.round(
      (similarity * W.preferenceMatch +
        quality * W.quality +
        popularity * W.popularity +
        freshness * W.freshness +
        planned) *
        1000,
    ) / 1000
  );
}

export function generateRecommendationReason(
  candidate: RecommendationCandidate,
  preferences: CategoryPreference,
) {
  const matches = candidateGenreMatches(candidate, preferences)
    .filter((genre) => genre.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key))
    .slice(0, 2)
    .map((genre) => preferences.genreLabels[genre.key] || genre.key);
  if (matches.length)
    return preferences.mode === "onboarding"
      ? `Among the ${matches.join(" and ")} genres you selected.`
      : `Matches your interest in ${matches.join(" and ")}.`;
  if (
    (candidate.externalRating || 0) >= 7 &&
    (candidate.externalRatingCount || 0) >= W.minimumRatingEvidence
  )
    return "Highly rated by audiences on its media provider.";
  return "Popular on its media provider. Rate a few titles to make these more personal.";
}

export function rankCandidates(
  candidates: RecommendationCandidate[],
  profile: PreferenceProfile,
  category: MediaType,
  limit = RECOMMENDATION_LIMITS.shortlistPerCategory,
  year = new Date().getUTCFullYear(),
): ScoredCandidate[] {
  const excluded = new Set(profile.excludedIds);
  const seen = new Set<string>();
  const preferences = profile.categories[category];
  return candidates
    .filter((candidate) => {
      if (
        candidate.type !== category ||
        !candidate.title ||
        !candidate.imageUrl ||
        !hasValidProviderIdentity(candidate) ||
        candidate.candidateId !== getCandidateId(candidate) ||
        excluded.has(candidate.candidateId) ||
        seen.has(candidate.candidateId)
      )
        return false;
      seen.add(candidate.candidateId);
      return true;
    })
    .map((candidate) => ({
      candidateId: candidate.candidateId,
      media: candidate,
      score: calculateRecommendationScore(candidate, preferences, year),
      reason: generateRecommendationReason(candidate, preferences),
    }))
    .sort(
      (a, b) => b.score - a.score || a.candidateId.localeCompare(b.candidateId),
    )
    .slice(
      0,
      Math.max(0, Math.min(limit, RECOMMENDATION_LIMITS.shortlistPerCategory)),
    );
}
