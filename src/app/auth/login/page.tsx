"use client"

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardHeader, CardContent, CardFooter } from '@/components/ui/card';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth, useFirestore, useUser } from '@/firebase';
import { signInWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import { googleErrorMessage, signInWithGoogle } from '@/lib/google-auth';
import { useToast } from '@/hooks/use-toast';
import { ensureUserProfile } from '@/lib/user-profile';
import { GoogleMark } from '@/components/google-mark';
import { BrandLogo } from '@/components/layout/brand-logo';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const auth = useAuth();
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    if (user && !loading) {
      router.replace('/feed');
    }
  }, [router, user, loading]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    
    setLoading(true);
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      await ensureUserProfile(db, userCredential.user);
      router.replace('/feed');
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Login Failed",
        description: "Please check your email and password, then try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    try {
      // Loading stays on after success, so the "already signed in" redirect
      // below cannot send a new member to the feed before the welcome page.
      router.replace(await signInWithGoogle(auth, db));
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Google Login Failed",
        description: googleErrorMessage(error),
      });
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

      <Card className="w-full max-w-md border-none shadow-2xl rounded-2xl overflow-hidden">
        <form onSubmit={handleLogin}>
          <CardHeader className="text-center pt-10 pb-6">
            <div className="mb-4 flex justify-center">
              <BrandLogo className="h-24 w-auto" priority />
            </div>
            <h1 className="font-headline text-3xl font-bold">Welcome back</h1>
            <p className="text-muted-foreground">Sign in to your media hub</p>
          </CardHeader>
          <CardContent className="space-y-4 px-8 pb-10">
            <div className="space-y-2">
              <label htmlFor="login-email" className="text-sm font-semibold">Email</label>
              <Input 
                id="login-email" type="email" 
                placeholder="name@example.com" 
                className="h-12 rounded-xl"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <label htmlFor="login-password" className="text-sm font-semibold">Password</label>
                <button type="button" className="text-xs text-primary font-bold hover:underline" onClick={async () => { if(!email) { toast({title:"Enter your email first."}); return; } try { await sendPasswordResetEmail(auth,email); toast({title:"Check your email for password reset instructions."}); } catch { toast({title:"Could not send reset email. Please try again.",variant:"destructive"}); } }}>Forgot password?</button>
              </div>
              <Input 
                id="login-password" type="password" 
                placeholder="••••••••" 
                className="h-12 rounded-xl"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Button 
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl mt-6 font-bold shadow-lg shadow-primary/20"
            >
              {loading && <Loader2 className="size-4 animate-spin mr-2" />}
              Sign in
            </Button>
            
            <div className="relative py-4">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t"></span></div>
              <div className="relative flex justify-center text-sm"><span className="bg-card px-3 text-muted-foreground">Or continue with</span></div>
            </div>
            
            <Button
              type="button"
              variant="outline"
              className="w-full h-12 rounded-xl font-semibold"
              disabled={loading}
              onClick={handleGoogleLogin}
            >
              <GoogleMark />
              Continue with Google
            </Button>
          </CardContent>
        </form>
        <CardFooter className="bg-muted/30 py-6 text-center justify-center">
          <p className="text-sm text-muted-foreground">
            Don’t have an account? <Link href="/auth/signup" className="text-primary font-bold hover:underline">Sign up</Link>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
