"use client";
import {
  collection,
  doc,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import {
  useCollection,
  useDoc,
  useFirestore,
  useMemoFirebase,
} from "@/firebase";
import { PostCard } from "./post-card";
import { Author } from "./author";
import type { SocialPost } from "@/lib/social";
import Link from "next/link";
import { useNormalizedMedia } from "@/hooks/use-normalized-media";
export function LikedPosts({ userId }: { userId: string }) {
  const db = useFirestore();
  const target = useMemoFirebase(
    () =>
      query(
        collection(db, "users", userId, "likes"),
        orderBy("createdAt", "desc"),
        limit(50),
      ),
    [db, userId],
  );
  const { data, isLoading, error } = useCollection<{ postId: string }>(target);
  return (
    <div className="space-y-4">
      {isLoading ? (
        <p>Loading likes…</p>
      ) : error ? (
        <p role="alert">Likes are private or unavailable.</p>
      ) : !data?.length ? (
        <p>No liked posts yet.</p>
      ) : (
        data.map((like) => <LinkedPost key={like.id} id={like.postId} />)
      )}
    </div>
  );
}
function LinkedPost({ id }: { id: string }) {
  const db = useFirestore();
  const target = useMemoFirebase(() => doc(db, "posts", id), [db, id]);
  const { data, isLoading, error } = useDoc<SocialPost>(target);
  return data ? (
    <PostCard post={data} />
  ) : (
    <p>
      {isLoading
        ? "Loading post…"
        : error
          ? "Post unavailable."
          : "This post was removed."}
    </p>
  );
}
export function ProfileReviews({ userId }: { userId: string }) {
  const db = useFirestore();
  const target = useMemoFirebase(
    () =>
      query(
        collection(db, "reviews"),
        where("userId", "==", userId),
        limit(50),
      ),
    [db, userId],
  );
  const { data: storedReviews, isLoading, error } = useCollection(target);
  const { data } = useNormalizedMedia(storedReviews);
  return (
    <div className="space-y-4">
      {isLoading ? (
        <p>Loading reviews…</p>
      ) : error ? (
        <p role="alert">Reviews are unavailable.</p>
      ) : !data?.length ? (
        <p>No reviews yet.</p>
      ) : (
        data.map((review) => (
          <article
            key={review.id}
            className="p-5 rounded-2xl border bg-card space-y-3"
          >
            <Author userId={review.userId} />
            <Link
              className="text-primary underline"
              href={
                "/media/" +
                review.mediaType +
                "/" +
                encodeURIComponent(review.mediaId)
              }
            >
              {review.title}
            </Link>
            <p className="whitespace-pre-wrap break-words">{review.content}</p>
          </article>
        ))
      )}
    </div>
  );
}
