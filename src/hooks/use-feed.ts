"use client";
import { useEffect, useState } from "react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { useCollection, useFirestore, useMemoFirebase } from "@/firebase";
import type { SocialPost } from "@/lib/social";

export function useFeed(mode: "global" | "following", userId?: string) {
  const db = useFirestore();
  const followQuery = useMemoFirebase(
    () => (userId ? collection(db, "users", userId, "following") : null),
    [db, userId],
  );
  const follows = useCollection(followQuery);
  const ids = (follows.data || []).map((item) => item.id).sort();
  const key = JSON.stringify([mode, userId, mode === "following" ? ids : []]);
  const [state, setState] = useState<{
    key: string;
    posts: SocialPost[];
    loading: boolean;
    error: boolean;
  }>({ key: "", posts: [], loading: true, error: false });
  useEffect(() => {
    let active = true;
    let failed = false;
    const [, , followedIds] = JSON.parse(key) as [string, string, string[]];
    const groups: string[][] = [];
    for (let index = 0; index < followedIds.length; index += 30)
      groups.push(followedIds.slice(index, index + 30));
    if (mode === "global") groups.push([]);
    if (!groups.length) {
      setState({ key, posts: [], loading: false, error: false });
      return;
    }
    const snapshots = new Map<number, SocialPost[]>();
    // Bounded queries support follow graphs larger than Firestore's IN limit.
    const stops = groups.map((group, index) =>
      onSnapshot(
        query(
          collection(db, "posts"),
          where("visibility", "==", "public"),
          ...(mode === "following" ? [where("userId", "in", group)] : []),
          orderBy("createdAt", "desc"),
          limit(50),
        ),
        (snapshot) => {
          if (!active || failed) return;
          snapshots.set(
            index,
            snapshot.docs.map(
              (doc) => ({ ...doc.data(), id: doc.id }) as SocialPost,
            ),
          );
          const unique = new Map(
            [...snapshots.values()].flat().map((post) => [post.id, post]),
          );
          const posts = [...unique.values()]
            .sort(
              (a, b) =>
                (b.createdAt?.toMillis() || Date.now()) -
                (a.createdAt?.toMillis() || Date.now()),
            )
            .slice(0, 50);
          setState({
            key,
            posts,
            loading: snapshots.size !== groups.length,
            error: false,
          });
        },
        () => {
          failed = true;
          if (active) setState({ key, posts: [], loading: false, error: true });
        },
      ),
    );
    return () => {
      active = false;
      stops.forEach((stop) => stop());
    };
  }, [db, key, mode]);
  return {
    posts: state.key === key ? state.posts : [],
    loading:
      state.key !== key ||
      state.loading ||
      (mode === "following" && follows.isLoading),
    error:
      (state.key === key && state.error) ||
      (mode === "following" && !!follows.error),
  };
}
