export type RatingScale = "stars" | "ten";

export type StoredRating = {
  rating?: unknown;
  ratingVersion?: unknown;
};

export const RATING_VERSION = 2;

/** Older records store 1–5 stars. Version 2 stores an integer from 1–10. */
export function normalizeRating(
  stored: StoredRating | number | null | undefined,
  version?: unknown,
): number | null {
  const value = typeof stored === "number" ? stored : stored?.rating;
  const ratingVersion =
    typeof stored === "number" ? version : stored?.ratingVersion;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (ratingVersion === RATING_VERSION)
    return Number.isInteger(value) && value >= 1 && value <= 10 ? value : null;
  if (ratingVersion !== undefined && ratingVersion !== 1) return null;
  return value >= 1 && value <= 5 ? value * 2 : null;
}

export function getUserRatingScale(
  profile?: { ratingScale?: unknown } | null,
): RatingScale {
  return profile?.ratingScale === "ten" ? "ten" : "stars";
}

/** Also accepts fractional community averages, which are already normalized. */
export function convertRatingForDisplay(
  normalizedRating: number,
  scale: RatingScale,
): number {
  return scale === "stars" ? normalizedRating / 2 : normalizedRating;
}

export function formatRating(
  normalizedRating: number,
  scale: RatingScale,
  decimalPlaces = 1,
): string {
  const value = convertRatingForDisplay(normalizedRating, scale);
  const text = Number(value.toFixed(decimalPlaces)).toString();
  return `${text} / ${scale === "stars" ? 5 : 10}`;
}

export function averageNormalizedRatings(
  ratings: readonly StoredRating[],
): { average: number | null; count: number } {
  const values = ratings
    .map((rating) => normalizeRating(rating))
    .filter((rating): rating is number => rating !== null);
  return {
    average: values.length
      ? values.reduce((total, rating) => total + rating, 0) / values.length
      : null,
    count: values.length,
  };
}
