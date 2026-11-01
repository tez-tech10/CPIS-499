import type { User } from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc, type Firestore } from "firebase/firestore";

interface EnsureUserProfileOptions {
  username?: string;
  avatarUrl?: string;
  coverPhotoUrl?: string;
}

export async function ensureUserProfile(
  db: Firestore,
  user: User,
  options: EnsureUserProfileOptions = {}
) {
  const userRef = doc(db, "users", user.uid);
  const snapshot = await getDoc(userRef);

  if (snapshot.exists()) {
    return;
  }

  const fallbackUsername =
    options.username?.trim() ||
    user.displayName?.trim() ||
    user.email?.split("@")[0] ||
    "User";

  await setDoc(userRef, {
    id: user.uid,
    username: fallbackUsername,
    avatarUrl: options.avatarUrl || user.photoURL || "",
    coverPhotoUrl: options.coverPhotoUrl || "",
    bio: "",
    showLikesPublicly: true,
    showPostsPublicly: true,
    showListsPublicly: false,
    ratingScale: "stars",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
