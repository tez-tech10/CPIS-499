"use client";
import { useMemo, useSyncExternalStore } from "react";
import { doc, onSnapshot, type Firestore } from "firebase/firestore";
import { useFirestore } from "@/firebase";

export type PublicProfile = {
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  showLikesPublicly?: boolean;
  showListsPublicly?: boolean;
  ratingScale?: "stars" | "ten";
};
type Entry = {
  value: PublicProfile | null;
  listeners: Set<() => void>;
  stop?: () => void;
};
const stores = new WeakMap<Firestore, Map<string, Entry>>();

// Share one live subscription per UID, even when an author appears on many cards.
export function useProfile(userId: string) {
  const db = useFirestore();
  const entry = useMemo(() => {
    let profiles = stores.get(db);
    if (!profiles) {
      profiles = new Map();
      stores.set(db, profiles);
    }
    if (!profiles.has(userId))
      profiles.set(userId, { value: null, listeners: new Set() });
    return profiles.get(userId)!;
  }, [db, userId]);
  const subscribe = useMemo(
    () => (listener: () => void) => {
      entry.listeners.add(listener);
      if (!entry.stop && userId)
        entry.stop = onSnapshot(
          doc(db, "users", userId),
          (snapshot) => {
            entry.value = snapshot.exists() ? snapshot.data() : null;
            entry.listeners.forEach((notify) => notify());
          },
          () => {
            entry.value = null;
            entry.listeners.forEach((notify) => notify());
          },
        );
      return () => {
        entry.listeners.delete(listener);
        if (!entry.listeners.size) {
          entry.stop?.();
          entry.stop = undefined;
          entry.value = null;
        }
      };
    },
    [db, entry, userId],
  );
  return useSyncExternalStore(
    subscribe,
    () => entry.value,
    () => null,
  );
}
