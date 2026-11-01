"use client";
import { savedMediaQuery, latestSavedMedia } from "@/lib/saved-media";
import { normalizeStatus, mediaSourceFields } from "@/lib/media-model";
import { mediaLabels } from "@/lib/media-model";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useRequireAuthentication } from "@/components/auth-required";
import { MediaCommunity } from "@/components/media-community";
import { MainNav } from "@/components/layout/main-nav";
import RatingComponent from "@/components/RatingComponent";
import {
  getMediaDetails,
  getUserMediaDocId,
  MediaItem,
} from "@/lib/media-service";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useUser,
  useFirestore,
  useCollection,
  useMemoFirebase,
} from "@/firebase";
import { doc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { useToast } from "@/hooks/use-toast";
import { normalizeRating, RATING_VERSION } from "@/lib/ratings";

export default function MediaDetailPage({
  params,
}: {
  params: Promise<{ type: string; id: string }>;
}) {
  const resolvedParams = use(params);
  const requireAuthentication = useRequireAuthentication();
  const { user } = useUser();
  const db = useFirestore();
  const { toast } = useToast();

  const mediaKey = `${resolvedParams.type}:${resolvedParams.id}`;
  const [mediaResult, setMediaResult] = useState<{
    key: string;
    media: MediaItem | null;
  } | null>(null);
  const loading = mediaResult?.key !== mediaKey;
  const media = mediaResult?.key === mediaKey ? mediaResult.media : null;
  const [status, setStatus] = useState<string>("plan_to");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getMediaDetails(resolvedParams.type, resolvedParams.id)
      .then((data) => {
        if (active)
          setMediaResult({
            key: `${resolvedParams.type}:${resolvedParams.id}`,
            media: data,
          });
      })
      .catch(() => {
        if (active)
          setMediaResult({
            key: `${resolvedParams.type}:${resolvedParams.id}`,
            media: null,
          });
      });
    return () => {
      active = false;
    };
  }, [resolvedParams.type, resolvedParams.id]);
  const savedRef = useMemoFirebase(
    () =>
      user && media ? savedMediaQuery(db, user.uid, "mediaLists", media) : null,
    [db, user?.uid, media],
  );
  const {
    data: savedItems,
    isLoading: savedLoading,
    error: savedError,
  } = useCollection(savedRef);
  const savedItem = media ? latestSavedMedia(savedItems, media) : null;
  useEffect(() => {
    setStatus(normalizeStatus(savedItem?.status || "plan_to"));
  }, [savedItem]);

  const handleSaveToList = async () => {
    if (
      !requireAuthentication() ||
      !media ||
      !user ||
      saving ||
      savedLoading ||
      savedError
    )
      return;

    setSaving(true);
    try {
      const mediaDocId = getUserMediaDocId(media);
      const itemRef = doc(
        db,
        "users",
        user.uid,
        "mediaLists",
        savedItem?.id || mediaDocId,
      );
      const ratingSnap = await getDocs(
        savedMediaQuery(db, user.uid, "ratings", media),
      );
      const savedRating = latestSavedMedia(
        ratingSnap.docs.map((record) => ({
          ...record.data(),
          id: record.id,
          rating: record.data().rating,
        })),
        media,
      );
      const rating = normalizeRating(savedRating);

      await setDoc(
        itemRef,
        {
          userId: user.uid,
          mediaItemId: media.id,
          status: status,
          title: media.title,
          posterUrl: media.imageUrl,
          mediaType: media.type,
          ...mediaSourceFields(media),
          ...(rating !== null ? { rating, ratingVersion: RATING_VERSION } : {}),
          ...(!savedItem ? { addedAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      toast({
        title: "List Updated",
        description: `${media.title} has been saved to your ${status.replace("_", " ")} list.`,
      });
    } catch (error) {
      console.error("Failed to save list item:", error);
      toast({
        variant: "destructive",
        title: "Could not save to list",
        description: "Please check your connection and try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );

  if (!media)
    return (
      <div className="p-8 text-center">
        Media is unavailable.{" "}
        <Link href="/search" className="underline">
          Return to discovery
        </Link>
      </div>
    );

  return (
    <div className="min-h-screen bg-background">
      <MainNav />
      <main className="md:pl-64 pb-20 md:pb-0">
        <div className="max-w-5xl mx-auto px-4 py-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-6">
              <Card className="border-none shadow-lg overflow-hidden rounded-3xl">
                {media.imageUrl ? (
                  <img
                    src={media.imageUrl}
                    alt={media.title}
                    className="w-full aspect-[2/3] object-cover"
                  />
                ) : (
                  <div className="w-full aspect-[2/3] bg-muted flex items-center justify-center px-6 text-center font-bold text-muted-foreground">
                    {media.title}
                  </div>
                )}
              </Card>

              <div className="space-y-4">
                {savedError && (
                  <p role="alert">
                    Your saved status is unavailable. Please reload before
                    updating it.
                  </p>
                )}
                <div className="p-6 bg-card rounded-3xl shadow-sm space-y-4">
                  <h3 className="font-bold text-lg">Add to your list</h3>
                  <div className="space-y-2">
                    <label
                      htmlFor="media-status"
                      className="text-xs font-semibold text-muted-foreground uppercase"
                    >
                      Status
                    </label>
                    <Select value={status} onValueChange={setStatus}>
                      <SelectTrigger
                        id="media-status"
                        className="w-full h-12 rounded-xl"
                      >
                        <SelectValue placeholder="Select Status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="plan_to">Planned</SelectItem>
                        <SelectItem value="consuming">
                          Currently{" "}
                          {media.type === "game"
                            ? "Playing"
                            : media.type === "music"
                              ? "Listening"
                              : "Watching"}
                        </SelectItem>
                        <SelectItem value="completed">Completed</SelectItem>
                        <SelectItem value="on_hold">On Hold</SelectItem>
                        <SelectItem value="dropped">Dropped</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    className="w-full h-12 rounded-xl gap-2 font-bold shadow-md shadow-primary/20"
                    onClick={handleSaveToList}
                    disabled={saving || savedLoading || !!savedError}
                  >
                    {saving ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      <Plus className="size-5" />
                    )}
                    Save Update
                  </Button>
                </div>
              </div>
            </div>

            <div className="md:col-span-2 space-y-8">
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Badge
                    variant="secondary"
                    className="rounded-md uppercase tracking-wide px-3"
                  >
                    {mediaLabels[media.type]}
                  </Badge>
                  {media.year && (
                    <span className="text-muted-foreground">{media.year}</span>
                  )}
                </div>
                <h1 className="font-headline text-4xl md:text-5xl font-bold tracking-tight">
                  {media.title}
                </h1>
                <RatingComponent media={media} />
                <div className="flex flex-wrap gap-2">
                  {media.genres.map((g) => (
                    <Badge
                      key={g}
                      variant="outline"
                      className="rounded-full px-4 py-1"
                    >
                      {g}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <h2 className="font-bold text-2xl">Description</h2>
                <p className="text-lg text-muted-foreground leading-relaxed whitespace-pre-wrap">
                  {media.description.replace(/<[^>]*>/g, "")}
                </p>
              </div>
            </div>
          </div>
          <MediaCommunity key={getUserMediaDocId(media)} media={media} />
        </div>
      </main>
    </div>
  );
}
