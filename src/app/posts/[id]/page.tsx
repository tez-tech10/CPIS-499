"use client";
import { use } from "react";
import { doc } from "firebase/firestore";
import { useDoc, useFirestore, useMemoFirebase } from "@/firebase";
import { MainNav } from "@/components/layout/main-nav";
import { PostCard } from "@/components/social/post-card";
import type { SocialPost } from "@/lib/social";
export default function PostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const db = useFirestore();
  const target = useMemoFirebase(() => doc(db, "posts", id), [db, id]);
  const { data, isLoading, error } = useDoc<SocialPost>(target);
  return (
    <>
      <MainNav />
      <main className="md:pl-64 pb-24">
        <div className="max-w-3xl mx-auto p-6">
          {isLoading ? (
            <p>Loading post…</p>
          ) : error ? (
            <p role="alert">Post unavailable.</p>
          ) : data ? (
            <PostCard post={data} />
          ) : (
            <p>This post was not found.</p>
          )}
        </div>
      </main>
    </>
  );
}
