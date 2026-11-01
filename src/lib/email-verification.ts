import { sendEmailVerification, type User } from "firebase/auth";
const cooldownMs = 60_000;
export async function requestVerificationEmail(user: User) {
  const key = "yml-verification-sent:" + user.uid;
  const lastSent = Number(sessionStorage.getItem(key) || 0);
  if (Date.now() - lastSent < cooldownMs)
    throw new Error("Please wait one minute before requesting another email.");
  await sendEmailVerification(user, { url: location.origin + "/auth/verify" });
  sessionStorage.setItem(key, String(Date.now()));
}
