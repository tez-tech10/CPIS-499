"use client";
import { useState } from "react";
import Link from "next/link";
import { reload, getIdToken } from "firebase/auth";
import { useUser } from "@/firebase";
import { Button } from "@/components/ui/button";
import { requestVerificationEmail } from "@/lib/email-verification";
export default function VerificationPage() {
  const { user, isUserLoading } = useUser();
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function check() {
    if (!user || busy) return;
    setBusy(true);
    try {
      await reload(user);
      await getIdToken(user, true);
      setVerified(user.emailVerified);
      setMessage(
        user.emailVerified
          ? "Email verified. Thank you!"
          : "Your email is not verified yet. Open the link in your inbox, then check again.",
      );
    } catch {
      setMessage("Could not check verification. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  async function resend() {
    if (!user || busy) return;
    setBusy(true);
    try {
      await requestVerificationEmail(user);
      setMessage("Verification email sent. Check your inbox and spam folder.");
    } catch (error) {
      setMessage(
        error instanceof Error && !("code" in error)
          ? error.message
          : "Could not send the email. Wait a minute and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen grid place-items-center p-6">
      <section className="max-w-lg w-full bg-card rounded-3xl border p-8 space-y-5">
        <h1 className="text-3xl font-bold">
          {verified || user?.emailVerified
            ? "Email verified"
            : "Verify your email"}
        </h1>
        {isUserLoading ? (
          <p>Loading…</p>
        ) : !user ? (
          <p>
            <Link className="text-primary underline" href="/auth/login">
              Sign in
            </Link>{" "}
            to check your email verification.
          </p>
        ) : (
          !(verified || user.emailVerified) && (
            <>
              <p>
                Open the verification link sent to {user.email}. You can keep
                exploring YML while you wait.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button disabled={busy} onClick={check}>
                  I’ve verified my email
                </Button>
                <Button disabled={busy} variant="outline" onClick={resend}>
                  Resend email
                </Button>
              </div>
            </>
          )
        )}
        <p role="status">{message}</p>
        <Button asChild variant="secondary">
          {/* New members land on the welcome questions; others are sent on to the feed. */}
          <Link href="/welcome">Continue to YML</Link>
        </Button>
      </section>
    </main>
  );
}
