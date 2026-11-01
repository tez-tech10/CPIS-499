"use client";
import { RecommendationSettings } from "@/components/recommendation-preferences";
import { setPostsPublic } from "@/lib/post-privacy";
import { useState } from "react";
import Link from "next/link";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  signOut,
} from "firebase/auth";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import {
  useAuth,
  useDoc,
  useFirestore,
  useMemoFirebase,
  useUser,
} from "@/firebase";
import { MainNav } from "@/components/layout/main-nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRequireAuthentication } from "@/components/auth-required";
import { useToast } from "@/hooks/use-toast";
import { getUserRatingScale } from "@/lib/ratings";
export default function SettingsPage() {
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const auth = useAuth();
  const requireAuthentication = useRequireAuthentication();
  const { toast } = useToast();
  const ref = useMemoFirebase(
    () => (user ? doc(db, "users", user.uid) : null),
    [db, user?.uid],
  );
  const { data: profile } = useDoc(ref);
  const [username, setUsername] = useState<string | null>(null);
  const [bio, setBio] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [busy, setBusy] = useState(false);
  async function persistSettings(action: () => Promise<void>, message: string) {
    if (!requireAuthentication() || busy) return;
    setBusy(true);
    try {
      await action();
      toast({ title: message });
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast({
        variant: "destructive",
        title: "Changes were not saved",
        description:
          code === "auth/requires-recent-login"
            ? "Confirm your current password and try again."
            : code === "auth/invalid-credential"
              ? "Your current password is incorrect."
              : code === "auth/email-already-in-use"
                ? "That email is already in use."
                : "Check the details and your connection, then try again.",
      });
    } finally {
      setBusy(false);
    }
  }
  async function reauthenticate() {
    if (!user) return;
    if (
      user.providerData.some((provider) => provider.providerId === "password")
    ) {
      if (!currentPassword) throw { code: "auth/requires-recent-login" };
      await reauthenticateWithCredential(
        user,
        EmailAuthProvider.credential(user.email!, currentPassword),
      );
    } else await reauthenticateWithPopup(user, new GoogleAuthProvider());
  }
  return (
    <>
      <MainNav />
      <main className="md:pl-64 pb-24">
        <div className="max-w-2xl mx-auto p-6 space-y-8">
          <h1 className="text-3xl font-bold">Settings</h1>
          {isUserLoading ? (
            <p>Loading…</p>
          ) : !user ? (
            <Button onClick={requireAuthentication}>
              Sign in to manage settings
            </Button>
          ) : (
            <>
              <section className="rounded-3xl border bg-card p-6 space-y-4">
                <h2 className="text-xl font-bold">Profile</h2>
                <label className="block">
                  Username
                  <Input
                    value={username ?? profile?.username ?? ""}
                    onChange={(event) => setUsername(event.target.value)}
                    maxLength={30}
                  />
                </label>
                <p className="text-sm text-muted-foreground">
                  3–30 letters, numbers, or underscores. Your profile link uses
                  your permanent user ID.
                </p>
                <label className="block">
                  Bio
                  <Textarea
                    maxLength={500}
                    value={bio ?? profile?.bio ?? ""}
                    onChange={(event) => setBio(event.target.value)}
                  />
                </label>
                <Button
                  disabled={busy}
                  onClick={() => {
                    const name = (username ?? profile?.username ?? "").trim();
                    if (!/^[a-zA-Z0-9_]{3,30}$/.test(name)) {
                      toast({
                        title: "Use 3–30 letters, numbers, or underscores.",
                      });
                      return;
                    }
                    void persistSettings(async () => {
                      await setDoc(
                        ref!,
                        {
                          username: name,
                          bio: bio ?? profile?.bio ?? "",
                          updatedAt: serverTimestamp(),
                        },
                        { merge: true },
                      );
                      await updateProfile(user, { displayName: name });
                    }, "Profile saved");
                  }}
                >
                  Save profile
                </Button>
                <Button asChild variant="outline">
                  <Link href={"/profile/" + user.uid}>
                    Change profile photos
                  </Link>
                </Button>
              </section>
              <section className="rounded-3xl border bg-card p-6 space-y-4">
                <h2 className="text-xl font-bold">Rating system</h2>
                <fieldset className="flex flex-wrap gap-6" aria-label="Rating system">
                  {[
                    { value: "stars", label: "5 Stars" },
                    { value: "ten", label: "1–10" },
                  ].map((option) => (
                    <label key={option.value} className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="rating-scale"
                        value={option.value}
                        checked={getUserRatingScale(profile) === option.value}
                        disabled={busy || !profile}
                        onChange={() =>
                          void persistSettings(
                            () => setDoc(ref!, { ratingScale: option.value, updatedAt: serverTimestamp() }, { merge: true }),
                            "Rating system saved",
                          )
                        }
                      />
                      {option.label}
                    </label>
                  ))}
                </fieldset>
                <p className="text-sm text-muted-foreground">
                  Choose how you enter and see ratings throughout YML. Switching
                  keeps every saved rating; odd scores out of 10 show as half stars.
                </p>
              </section>
              <RecommendationSettings />
              <section className="rounded-3xl border bg-card p-6 space-y-4">
                <h2 className="text-xl font-bold">Privacy</h2>
                {[
                  {
                    field: "showPostsPublicly",
                    label: "Show my posts publicly",
                  },
                  {
                    field: "showLikesPublicly",
                    label: "Show my likes publicly",
                  },
                  {
                    field: "showListsPublicly",
                    label: "Show my collection publicly",
                  },
                ].map((setting) => (
                  <label
                    key={setting.field}
                    className="flex gap-3 items-center"
                  >
                    <input
                      type="checkbox"
                      checked={
                        setting.field === "showListsPublicly"
                          ? profile?.[setting.field] === true
                          : profile?.[setting.field] !== false
                      }
                      disabled={busy || !profile}
                      onChange={(event) =>
                        void persistSettings(
                          () =>
                            setting.field === "showPostsPublicly"
                              ? setPostsPublic(
                                  db,
                                  user.uid,
                                  event.target.checked,
                                )
                              : setDoc(
                                  ref!,
                                  { [setting.field]: event.target.checked },
                                  { merge: true },
                                ),
                          "Privacy preference saved",
                        )
                      }
                    />
                    {setting.label}
                  </label>
                ))}
                <p className="text-sm text-muted-foreground">
                  Likes and posts are public by default. Turning either off
                  makes that section visible only to you. Private likes still
                  contribute to public post counts. Post privacy applies to
                  existing and future posts.
                </p>
              </section>
              <section className="rounded-3xl border bg-card p-6 space-y-4">
                <h2 className="text-xl font-bold">Account</h2>
                <p>{user.email}</p>
                <Link className="text-primary underline" href="/auth/verify">
                  {user.emailVerified ? "Email verified" : "Verify your email"}
                </Link>
                <label className="block">
                  Current password
                  <Input
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                  />
                </label>
                <label className="block">
                  New email
                  <Input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </label>
                <Button
                  disabled={busy || !email.includes("@")}
                  onClick={() =>
                    void persistSettings(async () => {
                      await reauthenticate();
                      await verifyBeforeUpdateEmail(user, email);
                      setEmail("");
                      setCurrentPassword("");
                    }, "Check your new inbox to confirm the email change")
                  }
                >
                  Change email
                </Button>
                <label className="block">
                  New password
                  <Input
                    type="password"
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                <Button
                  disabled={busy || password.length < 8}
                  onClick={() =>
                    void persistSettings(async () => {
                      await reauthenticate();
                      await updatePassword(user, password);
                      setPassword("");
                      setCurrentPassword("");
                    }, "Password updated")
                  }
                >
                  Change password
                </Button>
                <p className="text-sm text-muted-foreground">
                  Use at least 8 characters. Google accounts confirm identity in
                  a secure popup.
                </p>
                <Button
                  variant="outline"
                  onClick={() =>
                    void persistSettings(() => signOut(auth), "Signed out")
                  }
                >
                  Sign out
                </Button>
              </section>
            </>
          )}
        </div>
      </main>
    </>
  );
}
