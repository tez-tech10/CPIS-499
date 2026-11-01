"use client";

import { savedMediaQuery, latestSavedMedia } from "@/lib/saved-media";
import { mediaSourceFields } from "@/lib/media-model";
import { useRequireAuthentication } from "@/components/auth-required";
import { useEffect, useState } from "react";
import {
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  writeBatch,
} from "firebase/firestore";
import { Loader2 } from "lucide-react";

import { useFirestore, useUser } from "@/firebase";
import { useToast } from "@/hooks/use-toast";
import { getUserMediaDocId, type MediaItem } from "@/lib/media-service";
import { useRatingScale } from "@/hooks/use-rating-scale";
import { invalidateRecommendationClientCache } from "@/hooks/use-recommendations";
import { RatingDisplay, RatingStar } from "@/components/rating-display";
import { formatRating, normalizeRating, RATING_VERSION } from "@/lib/ratings";

interface RatingComponentProps {
  media: MediaItem;
}

function isPermissionDenied(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "permission-denied"
  );
}

export default function RatingComponent({ media }: RatingComponentProps) {
  const { user } = useUser();
  const requireAuthentication = useRequireAuthentication();
  const db = useFirestore();
  const { toast } = useToast();
  const scale = useRatingScale();
  const [rating, setRating] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState(false);

  useEffect(() => {
    let isActive = true;

    async function loadRating() {
      setRating(null);
      setReadError(false);
      setReading(true);
      if (!user || !db) {
        setReading(false);
        return;
      }

      try {
        const snap = await getDocs(
          savedMediaQuery(db, user.uid, "ratings", media),
        );
        let saved = latestSavedMedia(
          snap.docs.map((record) => ({
            ...record.data(),
            id: record.id,
            rating: record.data().rating,
          })),
          media,
        );
        // Some older imports kept a rating only in the collection record.
        if (!saved) {
          const lists = await getDocs(
            savedMediaQuery(db, user.uid, "mediaLists", media),
          );
          saved = latestSavedMedia(
            lists.docs.map((record) => ({
              ...record.data(),
              id: record.id,
              rating: record.data().rating,
            })),
            media,
          );
        }
        if (!isActive) return;

        setRating(normalizeRating(saved));
      } catch (error) {
        console.error("Failed to load rating:", error);
        if (isActive) setReadError(true);
      } finally {
        if (isActive) setReading(false);
      }
    }

    loadRating();

    return () => {
      isActive = false;
    };
  }, [db, media, user]);

  const saveRating = async (value: number) => {
    if (!requireAuthentication() || !user || loading || reading || readError)
      return;

    const uid = user.uid;
    setLoading(true);

    try {
      const mediaDocId = getUserMediaDocId(media);
      const savedRatings = await getDocs(
        savedMediaQuery(db, uid, "ratings", media),
      );
      const savedRating = latestSavedMedia(
        savedRatings.docs.map((record) => ({
          ...record.data(),
          id: record.id,
          rating: record.data().rating,
        })),
        media,
      );
      const ratingRef = doc(
        db,
        "users",
        uid,
        "ratings",
        savedRating?.id || mediaDocId,
      );
      const ratingData = {
        ...mediaSourceFields(media),
        userId: uid,
        mediaId: media.id,
        mediaType: media.type,
        mediaKey: mediaDocId,
        rating: value,
        ratingVersion: RATING_VERSION,
        updatedAt: serverTimestamp(),
      };

      const listSnap = await getDocs(
        savedMediaQuery(db, uid, "mediaLists", media),
      );
      const savedList = latestSavedMedia(
        listSnap.docs.map((record) => ({
          ...record.data(),
          id: record.id,
          rating: record.data().rating,
        })),
        media,
      );

      async function savePrivateRating(legacyRules: boolean) {
        const batch = writeBatch(db);
        batch.set(
          ratingRef,
          {
            mediaId: media.id,
            mediaType: media.type,
            ...mediaSourceFields(media),
            mediaKey: mediaDocId,
            title: media.title,
            imageUrl: media.imageUrl,
            // Older rules allow 1–5. Keep scores through 5 as version 2, then
            // encode 6–10 as exact half-star equivalents for those rules.
            rating: legacyRules ? (value <= 5 ? value : value / 2) : value,
            ratingVersion: legacyRules && value > 5 ? 1 : RATING_VERSION,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        if (savedList?.id) {
          batch.set(
            doc(db, "users", uid, "mediaLists", savedList.id),
            {
              rating: value,
              ratingVersion: RATING_VERSION,
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
        }
        await batch.commit();
      }

      let savedWithLegacyRules = false;
      try {
        await savePrivateRating(false);
      } catch (error) {
        if (!isPermissionDenied(error)) throw error;
        await savePrivateRating(true);
        savedWithLegacyRules = true;
      }

      setRating(value);
      // A new rating should influence the next personalized recommendation load.
      invalidateRecommendationClientCache(uid, true);

      let communityRatingSaved = true;
      let communityFailureCode = "";
      try {
        await setDoc(
          doc(db, "communityMedia", mediaDocId, "ratings", uid),
          ratingData,
        );
      } catch (error) {
        communityRatingSaved = false;
        const code =
          typeof error === "object" && error !== null && "code" in error
            ? String(error.code)
            : "unknown";
        communityFailureCode = code;
        console.warn("Community rating update failed:", code);
      }

      toast({
        title: "Rating saved",
        description: communityRatingSaved
          ? `You rated ${media.title} ${formatRating(value, scale)}.`
          : savedWithLegacyRules || communityFailureCode === "permission-denied"
            ? `Your rating is saved to your account. Deploy the current Firestore rules to update community ratings.`
            : `Your rating is saved to your account, but the community total did not update. Try again later.`,
      });
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String(error.code)
          : "unknown";
      console.error("Failed to save rating:", code);
      toast({
        variant: "destructive",
        title: "Unable to save rating",
        description:
          code === "permission-denied"
            ? "Firebase rejected this rating. Deploy the current YOMLS Firestore rules and try again."
            : code === "unauthenticated"
              ? "Your sign-in expired. Sign in again and retry."
              : "Check your connection and try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-muted-foreground">
          Rate this title
        </span>
        {loading || reading ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <fieldset className="flex flex-wrap gap-1.5" aria-label="Rating">
          {(scale === "stars"
            ? [1, 2, 3, 4, 5]
            : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
          ).map((choice) => {
            const value = scale === "stars" ? choice * 2 : choice;
            return (
              <label
                key={choice}
                className={`inline-flex cursor-pointer items-center justify-center rounded-lg border p-2 transition focus-within:ring-2 focus-within:ring-primary ${
                  rating === value
                    ? "border-primary bg-primary/10"
                    : "border-transparent hover:bg-secondary"
                } ${loading || reading || readError ? "cursor-wait opacity-60" : ""}`}
              >
                <input
                  type="radio"
                  name={`rating-${getUserMediaDocId(media)}`}
                  aria-label={
                    scale === "stars"
                      ? `${choice} star rating`
                      : `${choice} out of 10`
                  }
                  checked={rating === value}
                  disabled={loading || reading || readError}
                  onChange={() => void saveRating(value)}
                  className="sr-only"
                />
                {scale === "stars" ? (
                  <RatingStar fill={(rating || 0) / 2 - (choice - 1)} />
                ) : (
                  <span className="min-w-4 text-center font-semibold">
                    {choice}
                  </span>
                )}
              </label>
            );
          })}
        </fieldset>
        {rating !== null && (
          <RatingDisplay normalizedRating={rating} scale={scale} />
        )}
      </div>
      {!user && (
        <p className="text-sm text-muted-foreground">
          Sign in to save your rating and use it for personalized picks.
        </p>
      )}
      {readError && (
        <p role="alert" className="text-sm text-muted-foreground">
          Your saved rating is unavailable. Reload before changing it.
        </p>
      )}
    </div>
  );
}
