"use client";
import { getMediaKeys, mediaSourceFields } from "@/lib/media-model";
import { ContentActions } from "@/components/moderation/content-actions";
import { targetPaths } from "@/lib/moderation";
import { useState } from "react";
import {
  collection,
  doc,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import {
  useCollection,
  useDoc,
  useFirestore,
  useMemoFirebase,
  useUser,
} from "@/firebase";
import { getUserMediaDocId, type MediaItem } from "@/lib/media-service";
import { PostCard } from "@/components/social/post-card";
import { Author } from "@/components/social/author";
import { useRequireAuthentication } from "@/components/auth-required";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import type { SocialPost } from "@/lib/social";
import { averageNormalizedRatings, type StoredRating } from "@/lib/ratings";
import { RatingDisplay } from "@/components/rating-display";
export function MediaCommunity({ media }: { media: MediaItem }) {
  const db = useFirestore();
  const { user } = useUser();
  const requireAuthentication = useRequireAuthentication();
  const { toast } = useToast();
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const mediaKey = getUserMediaDocId(media);
  const legacyKey = getMediaKeys(media)[1];
  const postQuery = useMemoFirebase(
    () =>
      query(
        collection(db, "posts"),
        where("visibility", "==", "public"),
        where("taggedMediaKeys", "array-contains-any", getMediaKeys(media)),
        orderBy("createdAt", "desc"),
        limit(50),
      ),
    [db, mediaKey, media],
  );
  const reviewQuery = useMemoFirebase(
    () =>
      query(
        collection(db, "reviews"),
        where("mediaKey", "in", getMediaKeys(media)),
        orderBy("updatedAt", "desc"),
        limit(50),
      ),
    [db, mediaKey, media],
  );
  const ownReview = useMemoFirebase(
    () => (user ? doc(db, "reviews", user.uid + "_" + mediaKey) : null),
    [db, user?.uid, mediaKey],
  );
  const legacyReview = useMemoFirebase(
    () =>
      user && legacyKey ? doc(db, "reviews", user.uid + "_" + legacyKey) : null,
    [db, user?.uid, legacyKey],
  );
  const {
    data: currentReview,
    isLoading: currentReviewLoading,
    error: currentReviewError,
  } = useDoc(ownReview);
  const {
    data: oldReview,
    isLoading: oldReviewLoading,
    error: oldReviewError,
  } = useDoc(legacyReview);
  const reviewUnavailable =
    currentReviewLoading ||
    oldReviewLoading ||
    !!currentReviewError ||
    !!oldReviewError;
  const myReview = currentReview || oldReview;
  const posts = useCollection<SocialPost>(postQuery);
  const reviews = useCollection(reviewQuery);
  async function saveReview() {
    if (!requireAuthentication() || !user || busy || reviewUnavailable) return;
    if (!content.trim()) {
      toast({ title: "Write your review first." });
      return;
    }
    setBusy(true);
    try {
      await setDoc(
        doc(db, "reviews", myReview?.id || user.uid + "_" + mediaKey),
        {
          userId: user.uid,
          mediaId: media.id,
          mediaType: media.type,
          mediaKey: myReview?.mediaKey || mediaKey,
          ...mediaSourceFields(media),
          title: media.title,
          content: content.trim(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setContent("");
      toast({ title: "Review saved" });
    } catch {
      toast({ title: "Review could not be saved.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-10 space-y-8">
      <CommunityRating mediaKey={mediaKey} legacyKey={legacyKey} />
      <div className="space-y-4">
        <h2 className="text-2xl font-bold">Reviews</h2>
        {myReview && (
          <div className="p-4 border rounded-2xl">
            <h3 className="font-semibold">Your review</h3>
            <p>{myReview.content}</p>
            <Button
              variant="ghost"
              onClick={() => setContent(myReview.content)}
            >
              Edit your review
            </Button>
          </div>
        )}
        <Textarea
          aria-label="Your review"
          maxLength={5000}
          placeholder="What did you think?"
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
        <Button disabled={busy || reviewUnavailable} onClick={saveReview}>
          {busy ? "Saving…" : myReview ? "Update review" : "Write a review"}
        </Button>
        {reviews.isLoading ? (
          <p>Loading reviews…</p>
        ) : reviews.error ? (
          <p role="alert">Reviews unavailable.</p>
        ) : !reviews.data?.length ? (
          <p>No reviews yet.</p>
        ) : (
          reviews.data.map((review) => (
            <article
              key={review.id}
              className="bg-card border rounded-2xl p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <Author userId={review.userId} />
                <ContentActions
                  target={{
                    type: "review",
                    path: targetPaths.review(review.id),
                    ownerId: review.userId,
                    preview: review.content,
                  }}
                />
              </div>
              <p className="whitespace-pre-wrap break-words">
                {review.content}
              </p>
            </article>
          ))
        )}
      </div>
      <div className="space-y-4">
        <h2 className="text-2xl font-bold">Community posts</h2>
        {posts.isLoading ? (
          <p>Loading discussions…</p>
        ) : posts.error ? (
          <p role="alert">Discussions unavailable.</p>
        ) : !posts.data?.length ? (
          <p>No discussions yet. Tag this title in a post to start one.</p>
        ) : (
          posts.data.map((post) => <PostCard key={post.id} post={post} />)
        )}
      </div>
    </section>
  );
}

function CommunityRating({
  mediaKey,
  legacyKey,
}: {
  mediaKey: string;
  legacyKey?: string;
}) {
  const db = useFirestore();
  const ratingsQuery = useMemoFirebase(
    () =>
      query(collection(db, "communityMedia", mediaKey, "ratings"), limit(500)),
    [db, mediaKey],
  );
  const legacyRatingsQuery = useMemoFirebase(
    () =>
      legacyKey
        ? query(
            collection(db, "communityMedia", legacyKey, "ratings"),
            limit(500),
          )
        : null,
    [db, legacyKey],
  );
  const legacyRatings = useCollection<StoredRating & {
    updatedAt?: { toMillis: () => number };
  }>(legacyRatingsQuery);
  const ratings = useCollection<StoredRating & {
    updatedAt?: { toMillis: () => number };
  }>(ratingsQuery);
  // One vote per user even if both historical TV and canonical anime records exist.
  const combinedRatings = [
    ...(ratings.data || []),
    ...(legacyRatings.data || []),
  ].sort(
    (a, b) =>
      (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0),
  );
  const uniqueRatings = combinedRatings.filter(
    (rating, index) =>
      combinedRatings.findIndex((other) => other.id === rating.id) === index,
  );
  const { average, count } = averageNormalizedRatings(uniqueRatings);
  return (
    <div className="rounded-3xl bg-card border p-6">
      <h2 className="text-2xl font-bold">Community rating</h2>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {ratings.isLoading || legacyRatings.isLoading
          ? "Loading ratings…"
          : ratings.error || legacyRatings.error
            ? "Ratings unavailable."
            : average !== null
              ? <><RatingDisplay normalizedRating={average} /><span>· {count} ratings</span></>
              : "No ratings yet."}
      </div>
      {(ratings.data?.length === 500 || legacyRatings.data?.length === 500) && (
        <p>Based on up to 500 ratings per current or historical category.</p>
      )}
    </div>
  );
}
