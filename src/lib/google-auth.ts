import { GoogleAuthProvider, signInWithPopup, type Auth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import { ensureUserProfile } from "@/lib/user-profile";

/** Signs in with Google and returns where to go next: new members answer the
 * welcome questions first, so their recommendations work straight away. */
export async function signInWithGoogle(auth: Auth, db: Firestore) {
  const credential = await signInWithPopup(auth, new GoogleAuthProvider());
  const isNewMember = await ensureUserProfile(db, credential.user);
  return isNewMember ? "/welcome" : "/feed";
}

/** A readable reason instead of a generic failure, so problems can be fixed. */
export function googleErrorMessage(error: unknown) {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code: unknown }).code)
      : "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request")
    return "The Google window was closed before signing in.";
  if (code === "auth/popup-blocked")
    return "Your browser blocked the Google window. Allow pop-ups for this site and try again.";
  if (code === "auth/unauthorized-domain" || code === "auth/operation-not-allowed")
    return "Google sign-in is not enabled for this site yet. Please use email for now.";
  if (code === "auth/account-exists-with-different-credential")
    return "This email already has an account. Sign in with your email and password.";
  return "Google sign-in could not be completed (" + (code.split("/").pop() || "unknown") + "). Please try again.";
}
