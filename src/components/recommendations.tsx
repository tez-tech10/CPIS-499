"use client";
import { useState } from "react";
import Link from "next/link";
import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { useFirestore, useUser } from "@/firebase";
import { Button } from "@/components/ui/button";
import { mediaLabels, type MediaType } from "@/lib/media-model";
import { useRecommendations } from "@/hooks/use-recommendations";
import { useToast } from "@/hooks/use-toast";
import { normalizeRecommendationPreferences } from "@/lib/recommendations/client";
import {
  RecommendationPreferenceEditor,
  defaultRecommendationPreferences,
} from "./recommendation-preferences";

export function Recommendations() {
  const { user } = useUser();
  const firestore = useFirestore();
  const { toast } = useToast();
  const { data, loading, error, refresh } = useRecommendations(user);
  const [selectedCategory, setSelectedCategory] = useState<MediaType>("movie");
  const [editingInterests, setEditingInterests] = useState(false);
  const [dismissedCandidateIds, setDismissedCandidateIds] = useState<string[]>(
    [],
  );
  const [dismissalInProgressId, setDismissalInProgressId] = useState("");

  if (!user)
    return (
      <section className="rounded-3xl border bg-card p-5 space-y-3">
        <h2 className="text-xl font-bold">
          Get recommendations picked for you
        </h2>
        <p className="text-sm text-muted-foreground">
          Sign in to rate titles, choose genres and get personalized picks.
        </p>
        <Button asChild size="sm">
          <Link href="/auth/login">Sign in</Link>
        </Button>
      </section>
    );

  const categories =
    data?.categories.filter((category) =>
      category.items.some(
        (item) => !dismissedCandidateIds.includes(item.candidateId),
      ),
    ) || [];
  const activeCategory =
    categories.find((category) => category.type === selectedCategory) ||
    categories[0];
  const visibleRecommendations =
    activeCategory?.items
      .filter((item) => !dismissedCandidateIds.includes(item.candidateId))
      .slice(0, 6) || [];

  async function dismissRecommendation(candidateId: string) {
    if (!user || dismissalInProgressId) return;
    setDismissalInProgressId(candidateId);
    try {
      // Read current preferences so a dismissal preserves edits from Settings.
      await runTransaction(firestore, async (transaction) => {
        const preferenceDocument = doc(
          firestore,
          "users",
          user.uid,
          "private",
          "recommendations",
        );
        const snapshot = await transaction.get(preferenceDocument);
        const preferences = normalizeRecommendationPreferences({
          ...defaultRecommendationPreferences,
          ...data?.preferences,
          ...(snapshot.exists() ? snapshot.data() : {}),
        });
        const dismissedIds = [
          ...new Set([...preferences.dismissedIds, candidateId]),
        ].slice(-200);
        transaction.set(
          preferenceDocument,
          {
            ...preferences,
            dismissedIds,
            updatedAt: serverTimestamp(),
          },
        );
      });
      setDismissedCandidateIds((previous) => [...previous, candidateId]);
      await refresh();
    } catch {
      toast({
        title: "That preference could not be saved. Please try again.",
        variant: "destructive",
      });
    } finally {
      setDismissalInProgressId("");
    }
  }

  return (
    <section className="space-y-4 border-b pb-6" aria-label="Recommendations">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Discover your next favorite</h2>
        <div className="flex gap-2">
          {data && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditingInterests(!editingInterests)}
            >
              {editingInterests ? "Close interests" : "Edit interests"}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void refresh()}
          >
            Refresh picks
          </Button>
        </div>
      </div>

      {data && (!data.preferences.onboardingComplete || editingInterests) && (
        <RecommendationPreferenceEditor
          key={data.generatedAt}
          preferences={data.preferences}
          allowSkip={!data.preferences.onboardingComplete}
          onSaved={async () => {
            setEditingInterests(false);
            await refresh();
          }}
        />
      )}
      {loading && (
        <p role="status" className="text-muted-foreground">
          Finding titles for you…
        </p>
      )}
      {error && <p role="alert">{error}</p>}

      {!!categories.length && (
        <>
          <div
            className="flex gap-2 overflow-x-auto pb-2"
            aria-label="Recommendation categories"
          >
            {categories.map((category) => (
              <Button
                key={category.type}
                size="sm"
                variant={
                  activeCategory?.type === category.type ? "default" : "outline"
                }
                aria-pressed={activeCategory?.type === category.type}
                onClick={() => setSelectedCategory(category.type)}
              >
                {mediaLabels[category.type]}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {activeCategory?.mode === "popular"
              ? "Popular picks to explore. Rate titles or choose interests to make them yours."
              : activeCategory?.mode === "onboarding"
                ? "Picks based on the genres you selected."
                : "Recommended for you from your ratings, favorites and lists."}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {visibleRecommendations.map((recommendation) => (
              <article
                key={recommendation.candidateId}
                className="rounded-2xl border bg-card overflow-hidden"
              >
                <Link
                  href={
                    "/media/" +
                    recommendation.media.type +
                    "/" +
                    encodeURIComponent(recommendation.media.id)
                  }
                >
                  {recommendation.media.imageUrl ? (
                    <img
                      src={recommendation.media.imageUrl}
                      alt=""
                      className="aspect-[2/3] w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="aspect-[2/3] grid place-items-center bg-secondary font-bold">
                      YML
                    </div>
                  )}
                  <div className="p-3">
                    <h3 className="font-semibold leading-tight">
                      {recommendation.media.title}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-2">
                      {recommendation.reason}
                    </p>
                  </div>
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  className="m-1"
                  disabled={!!dismissalInProgressId}
                  aria-label={"Not interested in " + recommendation.media.title}
                  onClick={() =>
                    void dismissRecommendation(recommendation.candidateId)
                  }
                >
                  Not interested
                </Button>
              </article>
            ))}
          </div>
        </>
      )}

      {!loading && !error && data && !categories.length && (
        <p>
          No fresh picks are available right now.{" "}
          <Link href="/search" className="underline text-primary">
            Explore Discover
          </Link>{" "}
          or try refreshing later.
        </p>
      )}
    </section>
  );
}
