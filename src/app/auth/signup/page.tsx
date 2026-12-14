"use client";

import { ChangeEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword, updateProfile, type User } from "firebase/auth";
import { ArrowLeft, Camera, ImageIcon, Loader2, ShieldCheck } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GoogleMark } from '@/components/google-mark';
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAuth, useFirebaseApp, useFirestore } from "@/firebase";
import { useToast } from "@/hooks/use-toast";
import { uploadUserProfileImage, validateProfileImage } from "@/lib/profile-images";
import { requestVerificationEmail } from '@/lib/email-verification';
import { ensureUserProfile } from "@/lib/user-profile";
import { googleErrorMessage, signInWithGoogle } from "@/lib/google-auth";

export default function SignupPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [coverPreview, setCoverPreview] = useState("");
  const [loading, setLoading] = useState(false);

  const auth = useAuth();
  const firebaseApp = useFirebaseApp();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreview("");
      return;
    }

    const preview = URL.createObjectURL(avatarFile);
    setAvatarPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [avatarFile]);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreview("");
      return;
    }

    const preview = URL.createObjectURL(coverFile);
    setCoverPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [coverFile]);

  const handleImageChange = (
    event: ChangeEvent<HTMLInputElement>,
    setFile: (file: File | null) => void
  ) => {
    const file = event.target.files?.[0] || null;
    if (!file) {
      setFile(null);
      return;
    }

    const error = validateProfileImage(file);
    if (error) {
      toast({
        variant: "destructive",
        title: "Image not accepted",
        description: error,
      });
      event.target.value = "";
      setFile(null);
      return;
    }

    setFile(file);
  };

  const handleGoogleSignup = async () => {
    if (loading) return;
    setLoading(true);
    try {
      router.replace(await signInWithGoogle(auth, db));
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Google sign-up failed",
        description: googleErrorMessage(error),
      });
      setLoading(false);
    }
  };

  const handleSignup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email || !password || !username || loading) return;
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(username.trim())) { toast({title: "Use 3–30 letters, numbers, or underscores."}); return; }

    setLoading(true);
    let createdUser: User | null = null;

    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;
      createdUser = user;
      const [avatarUrl, coverPhotoUrl] = await Promise.all([
        avatarFile ? uploadUserProfileImage(firebaseApp, user.uid, "avatar", avatarFile) : Promise.resolve(""),
        coverFile ? uploadUserProfileImage(firebaseApp, user.uid, "cover", coverFile) : Promise.resolve(""),
      ]);

      await updateProfile(user, {
        displayName: username.trim(),
      });
      await ensureUserProfile(db, user, { username, avatarUrl, coverPhotoUrl });
      try { await requestVerificationEmail(user); } catch { toast({title:"Account created. Request a verification email from the next screen."}); }
      router.replace("/auth/verify");
    } catch (error: any) {
      if (createdUser) {
        await ensureUserProfile(db, createdUser, { username }).catch((profileError) => {
          console.warn("Could not create fallback user profile:", profileError);
        });

        toast({
          variant: "destructive",
          title: "Account created, but photos were not uploaded",
          description: error.message || "You can try adding your photos again from your profile.",
        });
        router.replace(`/profile/${createdUser.uid}`);
        return;
      }

      toast({
        variant: "destructive",
        title: "Signup failed",
        description: error.message || "Could not create account.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-background">
      <Link href="/" className="absolute top-8 left-8">
        <Button variant="ghost" className="rounded-full gap-2">
          <ArrowLeft className="size-4" />
          Back
        </Button>
      </Link>

      <Card className="w-full max-w-lg border-none shadow-2xl rounded-2xl overflow-hidden">
        <form onSubmit={handleSignup}>
          <CardHeader className="text-center pt-10 pb-6">
            <div className="mb-4 flex justify-center">
              <BrandLogo className="h-24 w-auto" priority />
            </div>
            <h1 className="font-headline text-3xl font-bold">Set up your account</h1>
            <p className="text-muted-foreground">Start your collection. Profile photos are optional.</p>
          </CardHeader>

          <CardContent className="space-y-4 px-8 pb-10">
            <div className="space-y-2">
              <label htmlFor="signup-username" className="text-sm font-semibold">Username</label>
              <Input
                id="signup-username" placeholder="johndoe"
                className="h-12 rounded-xl"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
              />
            </div>

            <div className="space-y-3">
              <label htmlFor="signup-avatar" className="text-sm font-semibold">Profile photo (optional)</label>
              <div className="flex items-center gap-4">
                <Avatar className="size-20 border">
                  <AvatarImage src={avatarPreview || undefined} className="object-cover" />
                  <AvatarFallback>{username?.[0]?.toUpperCase() || <Camera className="size-6" />}</AvatarFallback>
                </Avatar>
                <Input
                  id="signup-avatar"
                  type="file"
                  accept="image/*"
                  className="h-12 rounded-xl"
                  onChange={(event) => handleImageChange(event, setAvatarFile)}
                />
              </div>
            </div>

            <div className="space-y-3">
              <label htmlFor="signup-cover" className="text-sm font-semibold">Cover photo (optional)</label>
              <label className="block cursor-pointer overflow-hidden rounded-2xl border bg-muted/40">
                {coverPreview ? (
                  <img src={coverPreview} alt="Selected cover" className="h-32 w-full object-cover" />
                ) : (
                  <div className="h-32 w-full flex items-center justify-center text-muted-foreground">
                    <ImageIcon className="size-6" />
                  </div>
                )}
                {/* Plain input on purpose: the styled Input adds w-full, which beats
                    sr-only and made this hidden field widen the page on every screen. */}
                <input
                  type="file"
                  accept="image/*"
                  id="signup-cover"
                  className="sr-only"
                  onChange={(event) => handleImageChange(event, setCoverFile)}
                />
              </label>
            </div>

            <div className="space-y-2">
              <label htmlFor="signup-email" className="text-sm font-semibold">Email</label>
              <Input
                id="signup-email" type="email"
                placeholder="name@example.com"
                className="h-12 rounded-xl"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="signup-password" className="text-sm font-semibold">Password</label>
              <Input
                id="signup-password" type="password"
                minLength={8}
                autoComplete="new-password"
                placeholder="••••••••"
                className="h-12 rounded-xl"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>



            <Button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl mt-6 font-bold shadow-lg shadow-primary/20"
            >
              {loading && <Loader2 className="size-4 animate-spin mr-2" />}
              Create account
            </Button>

            <div className="relative py-4">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t"></span></div>
              <div className="relative flex justify-center text-sm"><span className="bg-card px-3 text-muted-foreground">Or sign up with</span></div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full h-12 rounded-xl font-semibold"
              disabled={loading}
              onClick={handleGoogleSignup}
            >
              <GoogleMark />
              Continue with Google
            </Button>
          </CardContent>
        </form>
        <CardFooter className="bg-muted/30 py-6 text-center justify-center">
          <p className="text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/auth/login" className="text-primary font-bold hover:underline">
              Log in
            </Link>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
