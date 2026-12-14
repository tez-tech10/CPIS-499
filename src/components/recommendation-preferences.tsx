"use client";
import { invalidateRecommendationClientCache } from "@/hooks/use-recommendations";
import { useState } from "react";
import { doc, serverTimestamp, runTransaction } from "firebase/firestore";
import { useDoc, useFirestore, useMemoFirebase, useUser } from "@/firebase";
import { mediaLabels, type MediaType } from "@/lib/media-model";
import { RECOMMENDATION_GENRES } from "@/lib/recommendations/model";
import {
  normalizeRecommendationPreferences,
  type RecommendationPreferences,
} from "@/lib/recommendations/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

export const defaultRecommendationPreferences: RecommendationPreferences = {
  interests: {},
  dismissedIds: [],
  onboardingComplete: false,
  aiEnabled: false,
};

interface RecommendationPreferenceEditorProps {
  preferences: RecommendationPreferences;
  onSaved?: () => void | Promise<void>;
  allowSkip?: boolean;
}

export function RecommendationPreferenceEditor({
  preferences,
  onSaved,
  allowSkip = false,
}: RecommendationPreferenceEditorProps) {
  const { user } = useUser();
  const firestore = useFirestore();
  const { toast } = useToast();
  const [interests, setInterests] = useState(preferences.interests);
  const [aiEnabled, setAiEnabled] = useState(preferences.aiEnabled);
  const [selectedCategory, setSelectedCategory] = useState<MediaType>("movie");
  const [savingPreferences, setSavingPreferences] = useState(false);
  const availableCategories = Object.entries(RECOMMENDATION_GENRES).filter(
    ([, genres]) => genres.length > 0,
  ) as [MediaType, readonly string[]][];
  const selectedGenres = interests[selectedCategory] || [];

  function selectGenre(genre: string) {
    setInterests((previous) => {
      const currentGenres = previous[selectedCategory] || [];
      const updatedGenres = currentGenres.includes(genre)
        ? currentGenres.filter((selectedGenre) => selectedGenre !== genre)
        : currentGenres.length < 8
          ? [...currentGenres, genre]
          : currentGenres;
      return { ...previous, [selectedCategory]: updatedGenres };
    });
  }

  async function savePreferences(skip = false) {
    if (!user || savingPreferences) return;
    setSavingPreferences(true);
    try {
      // Preserve valid dismissals while replacing obsolete fields from old docs.
      await runTransaction(firestore, async (transaction) => {
        const preferenceDocument = doc(
          firestore,
          "users",
          user.uid,
          "private",
          "recommendations",
        );
        const existing = await transaction.get(preferenceDocument);
        const currentPreferences = normalizeRecommendationPreferences(
          existing.exists()
            ? existing.data()
            : (preferences as unknown as Record<string, unknown>),
        );
        const selectedPreferences = normalizeRecommendationPreferences({
          interests: skip ? {} : interests,
          dismissedIds: currentPreferences.dismissedIds,
          aiEnabled: skip ? false : aiEnabled,
          onboardingComplete: true,
        });
        transaction.set(
          preferenceDocument,
          {
            ...selectedPreferences,
            updatedAt: serverTimestamp(),
          },
        );
      });
      // The next load must use the saved interests rather than a cached response.
      invalidateRecommendationClientCache(user.uid);
      toast({
        title: skip
          ? "Popular picks are ready"
          : "Recommendation interests saved",
      });
      try {
        await onSaved?.();
      } catch {
        toast({
          title: "Interests saved, but recommendations could not refresh yet.",
          variant: "destructive",
        });
      }
    } catch (error) {
      const rawCode =
        error && typeof error === "object" && "code" in error
          ? String(error.code)
          : "unknown";
      const code = rawCode.split("/").pop() || "unknown";
      console.error("Could not save recommendation interests", { code });
      toast({
        title:
          code === "permission-denied"
            ? "Firestore rules blocked this save. Deploy the current YOMLS rules and try again."
            : code === "unauthenticated"
              ? "Your session expired. Sign in again, then save your interests."
              : code === "unavailable"
                ? "Firestore is unavailable. Check your connection and try again."
                : `Your interests could not be saved (${code}). Please try again.`,
        variant: "destructive",
      });
    } finally {
      setSavingPreferences(false);
    }
  }

  return (
    <section className="rounded-2xl border bg-card p-5 space-y-4">
      <div>
        <h3 className="text-xl font-bold">What are you interested in?</h3>
        <p className="text-sm text-muted-foreground mt-1">
          Choose up to eight genres in each category. Your ratings and lists
          will gradually shape these picks.
        </p>
      </div>
      <div
        className="flex gap-2 overflow-x-auto pb-2"
        aria-label="Interest categories"
      >
        {availableCategories.map(([category]) => (
          <Button
            key={category}
            size="sm"
            type="button"
            variant={selectedCategory === category ? "default" : "outline"}
            aria-pressed={selectedCategory === category}
            disabled={savingPreferences}
            onClick={() => setSelectedCategory(category)}
          >
            {mediaLabels[category]}
          </Button>
        ))}
      </div>
      <div
        className="flex flex-wrap gap-2"
        aria-label={mediaLabels[selectedCategory] + " interests"}
      >
        {RECOMMENDATION_GENRES[selectedCategory].map((genre) => (
          <Button
            key={genre}
            size="sm"
            type="button"
            variant={selectedGenres.includes(genre) ? "default" : "outline"}
            aria-pressed={selectedGenres.includes(genre)}
            disabled={
              savingPreferences ||
              (selectedGenres.length >= 8 && !selectedGenres.includes(genre))
            }
            onClick={() => selectGenre(genre)}
          >
            {genre}
          </Button>
        ))}
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={aiEnabled}
          disabled={savingPreferences}
          onChange={(event) => setAiEnabled(event.target.checked)}
        />
        <span>
          Use AI to refine my recommendations
          <span className="block text-muted-foreground mt-1">
            Shares a compact genre summary and candidate metadata with Google
            Gemini or OpenAI. Your name, email and private reviews stay in YML.
            Recommendations keep working when this is off or unavailable.
          </span>
        </span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={savingPreferences}
          onClick={() => void savePreferences()}
        >
          {savingPreferences ? "Saving…" : "Save interests"}
        </Button>
        {allowSkip && (
          <Button
            type="button"
            variant="ghost"
            disabled={savingPreferences}
            onClick={() => void savePreferences(true)}
          >
            Skip for now
          </Button>
        )}
      </div>
    </section>
  );
}

export function RecommendationSettings() {
  const { user } = useUser();
  const firestore = useFirestore();
  const preferenceDocument = useMemoFirebase(
    () =>
      user
        ? doc(firestore, "users", user.uid, "private", "recommendations")
        : null,
    [firestore, user?.uid],
  );
  const { data, isLoading, error } = useDoc<
    RecommendationPreferences & {
      updatedAt?: { seconds: number; nanoseconds: number };
    }
  >(preferenceDocument);

  if (!user) return null;
  if (isLoading) return <p role="status">Loading recommendation interests…</p>;
  if (error)
    return <p role="alert">Recommendation interests are unavailable.</p>;

  return (
    <RecommendationPreferenceEditor
      key={`${user.uid}:${data?.updatedAt?.seconds || 0}:${data?.updatedAt?.nanoseconds || 0}`}
      preferences={{ ...defaultRecommendationPreferences, ...data }}
    />
  );
}
