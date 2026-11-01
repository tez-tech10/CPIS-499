"use client";

import { useUser } from "@/firebase";
import { useProfile } from "@/hooks/use-profile";
import { getUserRatingScale } from "@/lib/ratings";

/** The viewer's preference controls every rating they see, including averages. */
export function useRatingScale() {
  const { user } = useUser();
  const profile = useProfile(user?.uid || "");
  return getUserRatingScale(profile);
}
