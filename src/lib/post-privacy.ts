import {
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
// Atomic privacy changes keep the preference and existing posts consistent.
export async function setPostsPublic(
  db: Firestore,
  userId: string,
  isPublic: boolean,
) {
  const posts = await getDocs(
    query(collection(db, "posts"), where("userId", "==", userId)),
  );
  if (posts.size > 499)
    throw new Error(
      "This account needs a server-assisted privacy update because it has more than 499 posts.",
    );
  const batch = writeBatch(db);
  batch.update(doc(db, "users", userId), { showPostsPublicly: isPublic });
  for (const post of posts.docs)
    batch.update(post.ref, { visibility: isPublic ? "public" : "private" });
  await batch.commit();
}
