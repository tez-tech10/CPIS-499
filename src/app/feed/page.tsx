"use client";
import { Recommendations } from "@/components/recommendations";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PostCard } from "@/components/social/post-card";
import { PostComposer } from "@/components/social/post-composer";
import { useUser } from "@/firebase";
import { useRequireAuthentication } from "@/components/auth-required";
import { useFeed } from "@/hooks/use-feed";

export default function FeedPage() {
  const { user } = useUser();
  const requireAuthentication = useRequireAuthentication();
  const [selectedFeed, setSelectedFeed] = useState<"global" | "following">(
    "global",
  );
  const mode = user ? selectedFeed : "global";
  const { posts, loading, error } = useFeed(mode, user?.uid);
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <header>
        <h1 className="font-headline text-3xl md:text-4xl font-bold tracking-tight">Your media, your people</h1>
        <p className="text-muted-foreground mt-2">
          Discover what the YML community is watching, playing, and listening
          to.
        </p>
      </header>
      <Recommendations key={user?.uid || "guest"} />
      {user && <PostComposer user={user} />}
      <div className="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label="Feed selection"
        className="flex items-center gap-1 rounded-full border bg-card p-1 w-fit"
      >
        {(["global", "following"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={() => {
              if (value === "global" || requireAuthentication()) setSelectedFeed(value);
            }}
            className={`h-9 rounded-full px-4 text-sm font-medium transition-colors ${
              mode === value
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary"
            }`}
          >
            {value === "global" ? "Everyone" : "Following"}
          </button>
        ))}
      </div>
        <Link
          href="/people"
          className="h-9 inline-flex items-center rounded-full px-4 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
        >
          Find people
        </Link>
      </div>
      {loading ? (
        <div role="status" aria-label="Loading posts" className="space-y-4">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-2xl border bg-card p-5 space-y-3 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-full bg-secondary" />
                <div className="h-4 w-32 rounded bg-secondary" />
              </div>
              <div className="h-4 w-3/4 rounded bg-secondary" />
              <div className="h-4 w-1/2 rounded bg-secondary" />
            </div>
          ))}
        </div>
      ) : error ? (
        <p role="alert" className="rounded-2xl border bg-card p-6">
          The feed could not be loaded. Please try again shortly.
        </p>
      ) : posts.length ? (
        posts.map((post) => <PostCard key={post.id} post={post} />)
      ) : (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center">
          <p className="font-medium">
            {mode === "following" ? "Nothing from people you follow yet" : "No posts yet"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "following"
              ? "Follow a few members to build your feed."
              : "Be the first to share what you are watching."}
          </p>
          {mode === "following" && (
            <Button asChild variant="outline" className="mt-4">
              <Link href="/people">Find people</Link>
            </Button>
          )}
        </div>
      )}
      {posts.length === 50 && (
        <p className="text-sm text-muted-foreground">
          Showing the 50 most recent posts.
        </p>
      )}
    </div>
  );
}
