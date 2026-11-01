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
        <h1 className="text-3xl font-bold">Your media, your people</h1>
        <p className="text-muted-foreground mt-2">
          Discover what the YML community is watching, playing, and listening
          to.
        </p>
      </header>
      <Recommendations key={user?.uid || "guest"} />
      {user ? (
        <PostComposer user={user} />
      ) : (
        <div className="rounded-3xl bg-card border p-6">
          <h2 className="text-xl font-bold">Welcome to YML</h2>
          <p className="my-3 text-muted-foreground">
            Explore freely. Join when you’re ready to share your own story.
          </p>
          <Button onClick={requireAuthentication}>Create a post</Button>
        </div>
      )}
      <div className="flex gap-3" aria-label="Feed selection">
        <Button
          aria-pressed={mode === "global"}
          variant={mode === "global" ? "default" : "outline"}
          onClick={() => setSelectedFeed("global")}
        >
          Global
        </Button>
        <Button
          aria-pressed={mode === "following"}
          variant={mode === "following" ? "default" : "outline"}
          onClick={() => {
            if (requireAuthentication()) setSelectedFeed("following");
          }}
        >
          Following
        </Button>
        <Button asChild variant="ghost">
          <Link href="/people">Find people</Link>
        </Button>
      </div>
      {loading ? (
        <p role="status">Loading posts…</p>
      ) : error ? (
        <p role="alert">
          The feed could not be loaded. Please try again shortly.
        </p>
      ) : posts.length ? (
        posts.map((post) => <PostCard key={post.id} post={post} />)
      ) : (
        <p className="p-8 rounded-3xl border bg-card">
          {mode === "following"
            ? "No posts from people you follow yet. Find people to build your feed."
            : "No posts yet. Share your first media discovery."}
        </p>
      )}
      {posts.length === 50 && (
        <p className="text-sm text-muted-foreground">
          Showing the 50 most recent posts.
        </p>
      )}
    </div>
  );
}
