"use client";
import { MainNav } from "@/components/layout/main-nav";
import { Library } from "@/components/library";
import { useUser } from "@/firebase";
import { Button } from "@/components/ui/button";
import { useRequireAuthentication } from "@/components/auth-required";
export default function ListsPage() {
  const { user, isUserLoading } = useUser();
  const requireAuthentication = useRequireAuthentication();
  return (
    <>
      <MainNav />
      <main className="md:pl-64 pb-24">
        <div className="max-w-6xl mx-auto p-6 space-y-6">
          <h1 className="text-3xl font-bold">Your Lists</h1>
          {isUserLoading ? (
            <p>Loading…</p>
          ) : user ? (
            <Library userId={user.uid} />
          ) : (
            <>
              <p>
                Build a collection of movies, TV shows, anime, games, and music.
                Public collections are available from member profiles.
              </p>
              <Button onClick={requireAuthentication}>Create your list</Button>
            </>
          )}
        </div>
      </main>
    </>
  );
}
