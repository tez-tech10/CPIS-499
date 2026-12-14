"use client";
import { useState } from "react";
import Link from "next/link";
import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { useFirestore, useUser } from "@/firebase";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { HelpCircle, Sparkles, SlidersHorizontal } from "lucide-react";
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
      <section className="rounded-2xl border bg-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
        <div>
          <h2 className="text-lg font-semibold">Join YML to post, rate and get picks</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Answer three quick questions and we will recommend what to watch, play or hear next.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button asChild variant="outline">
            <Link href="/auth/login">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/auth/signup">Create account</Link>
          </Button>
        </div>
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

      {data && !data.preferences.onboardingComplete && !editingInterests && (
        <div className="rounded-2xl border bg-primary/5 p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold">Make these picks yours</h3>
            <p className="text-sm text-muted-foreground">
              Answer three quick questions about what you enjoy.
            </p>
          </div>
          <Button asChild>
            <Link href="/welcome">Get started</Link>
          </Button>
        </div>
      )}
      {data && editingInterests && (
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
      {loading && !categories.length && (
        <div role="status" aria-label="Finding titles for you" className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="rounded-2xl border bg-card overflow-hidden animate-pulse">
              <div className="aspect-[2/3] bg-secondary" />
              <div className="p-3 space-y-2">
                <div className="h-4 w-3/4 rounded bg-secondary" />
                <div className="h-3 w-1/2 rounded bg-secondary" />
              </div>
            </div>
          ))}
        </div>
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
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {data?.engine === "ai" ? (
              <Badge className="gap-1">
                <Sparkles className="size-3" /> AI-ranked
              </Badge>
            ) : (
              <Badge variant="secondary" className="gap-1">
                <SlidersHorizontal className="size-3" /> Matched to your taste
              </Badge>
            )}
            <span>
              {activeCategory?.mode === "popular"
                ? "Popular picks to explore. Rate titles or choose interests to make them yours."
                : activeCategory?.mode === "onboarding"
                  ? "Picks based on the genres you selected."
                  : "Recommended for you from your ratings, favorites and lists."}
            </span>
            <HowRecommendationsWork />
          </div>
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

/** Plain-language explanation of the recommendation pipeline. */
function HowRecommendationsWork() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="link" size="sm" className="h-auto gap-1 p-0">
          <HelpCircle className="size-4" /> How are these chosen?
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm space-y-3" align="start">
        <p className="font-semibold">How YML picks titles for you</p>
        <ol className="list-decimal space-y-1.5 pl-4 text-muted-foreground">
          <li>
            We read your <b>ratings, lists, favorites, reviews and likes</b>.
            High ratings and favorites count most; dropped titles count
            against a genre.
          </li>
          <li>
            That becomes a <b>genre profile</b> for each category. New members
            start from the genres they pick.
          </li>
          <li>
            We fetch <b>real titles</b> from TMDB (movies, TV, anime) and RAWG
            (games) in your top genres.
          </li>
          <li>
            Each title is <b>scored</b> on genre match, audience rating
            (only with enough votes), popularity and freshness. Titles you
            have already seen or dismissed are skipped.
          </li>
          <li>
            When enabled, <b>AI may reorder</b> the top picks. It cannot add
            titles, and it never sees your name, email or reviews.
          </li>
        </ol>
        <p className="text-xs text-muted-foreground">
          Each card says why it was picked. Use “Not interested” to teach it.
        </p>
      </PopoverContent>
    </Popover>
  );
}
