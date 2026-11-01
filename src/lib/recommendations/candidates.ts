import type { MediaType } from "../media-model";
import { discoverRecommendationMedia } from "../media-provider";
import {
  RECOMMENDATION_LIMITS,
  getCandidateId,
  hasValidProviderIdentity,
  type CategoryPreference,
  type RecommendationCandidate,
} from "./model";

export async function generateCandidates(
  category: MediaType,
  preferences: CategoryPreference,
): Promise<RecommendationCandidate[]> {
  // Genre IDs are selected on the provider side using its supported taxonomy.
  const preferredGenres = Object.entries(preferences.genreWeights)
    .filter(([, weight]) => weight > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 2)
    .map(([key]) => preferences.genreLabels[key] || key);
  const media = await discoverRecommendationMedia(category, preferredGenres);
  const seen = new Set<string>();
  return media
    .filter((item) => {
      const id = getCandidateId(item);
      if (
        item.type !== category ||
        !item.title ||
        !item.imageUrl ||
        !hasValidProviderIdentity(item) ||
        seen.has(id)
      )
        return false;
      seen.add(id);
      return true;
    })
    .slice(0, RECOMMENDATION_LIMITS.candidatesPerCategory)
    .map((item) => ({ ...item, candidateId: getCandidateId(item) }));
}
