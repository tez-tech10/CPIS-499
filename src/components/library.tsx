"use client";
import { useNormalizedMedia } from "@/hooks/use-normalized-media";
import { useState } from "react";
import Link from "next/link";
import {
  collection,
  query,
  orderBy,
  limit,
  doc,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import {
  useCollection,
  useFirestore,
  useMemoFirebase,
  useUser,
} from "@/firebase";
import { Button } from "@/components/ui/button";
import {
  filterLibrary,
  uniqueLibraryItems,
  mediaLabels,
  statuses,
  statusLabel,
} from "@/lib/media-model";
import { useToast } from "@/hooks/use-toast";
import { RatingDisplay } from "@/components/rating-display";
import { normalizeRating } from "@/lib/ratings";
type LibraryItem = {
  id: string;
  mediaItemId: string;
  mediaType: string;
  status: string;
  title: string;
  posterUrl?: string;
  favorite?: boolean;
  rating?: number;
  ratingVersion?: number;
};
export function Library({ userId }: { userId: string }) {
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [selectedMediaType, setSelectedMediaType] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [view, setView] = useState("grid");
  const [busy, setBusy] = useState("");
  const target = useMemoFirebase(
    () =>
      query(
        collection(db, "users", userId, "mediaLists"),
        orderBy("updatedAt", "desc"),
        limit(500),
      ),
    [db, userId],
  );
  const { data, isLoading, error } = useCollection<LibraryItem>(target);
  const normalized = useNormalizedMedia(data);
  const items = filterLibrary(
    uniqueLibraryItems(normalized.data),
    selectedMediaType,
    selectedStatus,
  );
  async function change(item: LibraryItem, remove = false) {
    setBusy(item.id);
    try {
      const ref = doc(db, "users", userId, "mediaLists", item.id);
      if (remove) await deleteDoc(ref);
      else await updateDoc(ref, { favorite: !item.favorite });
    } catch {
      toast({
        title: "Your list could not be updated.",
        variant: "destructive",
      });
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap gap-4">
        <label className="space-y-1">
          Media type
          <select
            aria-label="Media type"
            value={selectedMediaType}
            onChange={(event) => setSelectedMediaType(event.target.value)}
            className="block rounded-xl border bg-card p-3"
          >
            <option value="all">All media</option>
            {Object.entries(mediaLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          Status
          <select
            aria-label="Status filter"
            value={selectedStatus}
            onChange={(event) => setSelectedStatus(event.target.value)}
            className="block rounded-xl border bg-card p-3"
          >
            <option value="all">All statuses</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status, selectedMediaType)}
              </option>
            ))}
            <option value="favorites">Favorites</option>
          </select>
        </label>
        <Button
          className="self-end"
          variant="outline"
          onClick={() => setView(view === "grid" ? "list" : "grid")}
        >
          {view === "grid" ? "List view" : "Grid view"}
        </Button>
      </div>
      {isLoading || normalized.isLoading ? (
        <p role="status">Loading collection…</p>
      ) : error ? (
        <p role="alert">This collection is private or unavailable.</p>
      ) : !items.length ? (
        <div className="rounded-2xl border border-dashed p-8">
          <p>No titles match these filters.</p>
          <Link className="text-primary underline" href="/search">
            Discover media
          </Link>
        </div>
      ) : (
        <div
          className={
            view === "grid"
              ? "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4"
              : "space-y-4"
          }
        >
          {items.map((item) => (
            <article
              key={item.id}
              className="bg-card border rounded-2xl overflow-hidden"
            >
              <Link
                href={
                  "/media/" +
                  item.mediaType +
                  "/" +
                  encodeURIComponent(item.mediaItemId)
                }
                className={
                  view === "list" ? "flex items-center gap-4" : "block"
                }
              >
                {item.posterUrl ? (
                  <img
                    src={item.posterUrl}
                    alt=""
                    className={
                      view === "grid"
                        ? "aspect-[2/3] w-full object-cover"
                        : "w-16 h-24 object-cover"
                    }
                  />
                ) : (
                  <div className="p-6 bg-secondary">YML</div>
                )}
                <div className="p-3">
                  <h3 className="font-bold break-words">{item.title}</h3>
                  <p className="text-sm text-muted-foreground">
                    {statusLabel(item.status, item.mediaType)}
                    {item.favorite ? " · Favorite" : ""}
                  </p>
                  <RatingDisplay normalizedRating={normalizeRating(item)} className="mt-2 text-sm" />
                </div>
              </Link>
              {user?.uid === userId && (
                <div className="flex flex-wrap gap-1 p-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === item.id}
                    onClick={() => change(item)}
                  >
                    {item.favorite ? "Unfavorite" : "Favorite"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === item.id}
                    onClick={() => change(item, true)}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {normalized.unresolved && (
        <p role="status">
          Some older titles could not be checked. Their saved categories are
          shown; try again shortly.
        </p>
      )}
      {data?.length === 500 && (
        <p>Showing your 500 most recently updated titles.</p>
      )}
    </section>
  );
}
