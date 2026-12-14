
"use client"

import { use } from 'react';
import { MainNav } from '@/components/layout/main-nav';
import { useFirestore, useCollection, useDoc, useMemoFirebase } from '@/firebase';
import { collection, doc } from 'firebase/firestore';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardContent } from '@/components/ui/card';
import { Loader2, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase';

export default function FollowingPage({ params }: { params: Promise<{ uid: string }> }) {
  const resolvedParams = use(params);
  const db = useFirestore();
  const { user, isUserLoading } = useUser();
  const profileId = resolvedParams.uid === 'me' ? user?.uid : resolvedParams.uid;

  const followingQuery = useMemoFirebase(() => {
    if (!db || !profileId) return null;
    return collection(db, 'users', profileId, 'following');
  }, [db, user, profileId]);

  const { data: following, isLoading, error } = useCollection(followingQuery);

  if (isUserLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary" /></div>;
  }

  if (!profileId) return <Link href="/auth/login">Sign in to view your connections</Link>;
  return (
    <div className="min-h-screen bg-background">
      <MainNav />
      <main className="md:pl-64 pb-20 md:pb-0">
        <div className="max-w-4xl mx-auto px-6 py-8">
          <Link href={`/profile/${profileId}`}>
            <Button variant="ghost" className="gap-2 rounded-full mb-6">
              <ArrowLeft className="size-4" />
              Back to Profile
            </Button>
          </Link>
          <h1 className="text-3xl font-bold mb-8">Following</h1>

          {error ? <p role="alert">Connections could not be loaded.</p> : isLoading ? (
            <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary" /></div>
          ) : following && following.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {following.map(follow => (
                <FollowUserCard key={follow.id} userId={follow.followingId || follow.id} />
              ))}
            </div>
          ) : (
            <div className="text-center py-20 text-muted-foreground bg-white/50 border border-dashed rounded-2xl">
              Not following anyone yet.
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function FollowUserCard({ userId }: { userId: string }) {
  const db = useFirestore();
  const userRef = useMemoFirebase(() => {
    if (!db || !userId) return null;
    return doc(db, 'users', userId);
  }, [db, userId]);
  const { data: profile } = useDoc(userRef);
  const username = profile?.username || 'User';
  const handle = username;

  return (
    <Link href={`/profile/${userId}`}>
      <Card className="border-none shadow-sm hover:shadow-md transition-[color,background-color,border-color,box-shadow,transform,opacity] rounded-2xl overflow-hidden cursor-pointer bg-card">
        <CardContent className="p-4 flex items-center gap-4">
          <Avatar className="size-12">
            <AvatarImage src={profile?.avatarUrl || undefined} />
            <AvatarFallback>{username[0]?.toUpperCase() || ""}</AvatarFallback>
          </Avatar>
          <div>
            <p className="font-bold">{username}</p>
            <p className="text-xs text-muted-foreground">@{handle}</p>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
