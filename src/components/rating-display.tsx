"use client";

import { Star } from "lucide-react";
import { useRatingScale } from "@/hooks/use-rating-scale";
import { formatRating, type RatingScale } from "@/lib/ratings";

export function RatingStar({ fill }: { fill: number }) {
  return (
    <span className="relative inline-flex size-5" aria-hidden="true">
      <Star className="size-5 text-muted-foreground" />
      <span
        className="absolute inset-y-0 left-0 overflow-hidden text-yellow-400"
        style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }}
      >
        <Star className="size-5 fill-current" />
      </span>
    </span>
  );
}

export function RatingDisplay({
  normalizedRating,
  scale,
  className = "",
}: {
  normalizedRating: number | null;
  scale?: RatingScale;
  className?: string;
}) {
  const viewerScale = useRatingScale();
  const displayScale = scale || viewerScale;
  if (normalizedRating === null) return null;
  const label = formatRating(normalizedRating, displayScale);
  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
      {displayScale === "stars" && (
        <span className="inline-flex gap-0.5" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((star) => (
            <RatingStar key={star} fill={normalizedRating / 2 - (star - 1)} />
          ))}
        </span>
      )}
      <span>{label}</span>
    </span>
  );
}
