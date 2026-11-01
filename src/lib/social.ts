import type { User } from "firebase/auth";

export type UserSummary = {
  name: string;
  avatar: string;
  handle: string;
};

export type PostMediaType = "image" | "gif";

export type SocialPost = {
  visibility?: "public" | "private";
  id: string;
  userId: string;
  content: string;
  taggedMediaKeys?: string[];
  taggedMedia?: (Partial<import("./media-model").MediaSource> & {
    id: string;
    type: import("./media-model").MediaType;
    title: string;
  })[];
  mediaUrl?: string;
  mediaType?: PostMediaType;
  createdAt?: import("firebase/firestore").Timestamp;
  user?: UserSummary;
};

export type PostComment = {
  mediaUrl?: string;
  mediaType?: PostMediaType;
  id: string;
  postId: string;
  userId: string;
  content: string;
  createdAt?: any;
  user?: UserSummary;
};

type UserSummaryProfile = {
  avatarUrl?: string;
  displayName?: string;
  username?: string;
};

export function getUserSummary(
  user: User,
  profile?: UserSummaryProfile | null,
): UserSummary {
  const fallbackName = user.email?.split("@")[0] || "Anonymous";
  const profileName = profile?.displayName?.trim() || profile?.username?.trim();

  return {
    name: profileName || user.displayName || fallbackName,
    avatar: profile?.avatarUrl || user.photoURL || "",
    handle: profile?.username || user.displayName || "user",
  };
}
