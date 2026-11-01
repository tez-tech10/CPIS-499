import {
  doc,
  runTransaction,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
export async function toggleLike(
  db: Firestore,
  userId: string,
  postId: string,
) {
  // Count and relationship records commit together.
  await runTransaction(db, async (transaction) => {
    const postRef = doc(db, "posts", postId);
    const likeRef = doc(db, "posts", postId, "likes", userId);
    const savedRef = doc(db, "users", userId, "likes", postId);
    const [post, like] = await Promise.all([
      transaction.get(postRef),
      transaction.get(likeRef),
    ]);
    if (!post.exists()) throw new Error("This post is no longer available.");
    if (like.exists()) {
      transaction.delete(likeRef);
      transaction.delete(savedRef);
    } else {
      const data = { userId, postId, createdAt: serverTimestamp() };
      transaction.set(likeRef, data);
      transaction.set(savedRef, data);
    }
    transaction.update(postRef, {
      likesCount: Math.max(
        0,
        Number(post.data().likesCount || 0) + (like.exists() ? -1 : 1),
      ),
    });
  });
}
export async function setFollowing(
  db: Firestore,
  followerId: string,
  followingId: string,
  following: boolean,
) {
  if (followerId === followingId) return;
  const batch = writeBatch(db);
  const outward = doc(db, "users", followerId, "following", followingId);
  const inward = doc(db, "users", followingId, "followers", followerId);
  if (following) {
    const relationship = {
      followerId,
      followingId,
      createdAt: serverTimestamp(),
    };
    batch.set(outward, relationship);
    batch.set(inward, relationship);
  } else {
    batch.delete(outward);
    batch.delete(inward);
  }
  await batch.commit();
}
