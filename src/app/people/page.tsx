"use client";
import { collection, limit, query } from "firebase/firestore";
import { useCollection, useFirestore, useMemoFirebase } from "@/firebase";
import { MainNav } from "@/components/layout/main-nav";
import { Author } from "@/components/social/author";
export default function PeoplePage() {
  const db = useFirestore();
  const target = useMemoFirebase(
    () => query(collection(db, "users"), limit(100)),
    [db],
  );
  const { data, isLoading, error } = useCollection(target);
  return (
    <>
      <MainNav />
      <main className="md:pl-64 pb-24">
        <div className="max-w-4xl mx-auto p-6 space-y-6">
          <h1 className="text-3xl font-bold">Find your people</h1>
          {isLoading ? (
            <p>Loading members…</p>
          ) : error ? (
            <p role="alert">Members are unavailable.</p>
          ) : !data?.length ? (
            <p>No members yet.</p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {data.map((profile) => (
                <div
                  key={profile.id}
                  className="p-4 border rounded-2xl bg-card"
                >
                  <Author userId={profile.id} />
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
