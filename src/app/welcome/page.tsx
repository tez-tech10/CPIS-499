"use client";

/**
 * Welcome flow for new members: three short questions that give the
 * recommendation engine something to work with on the very first visit.
 *
 *  1. Which categories do you enjoy?      -> which rows we recommend
 *  2. Which genres do you like?           -> preferences.interests (onboarding signal)
 *  3. Tap titles you loved                -> library items, Completed + Favorite
 *                                            (the strongest behavioural signal)
 *
 * Every step can be skipped. Answers are saved to the same documents the rest
 * of the app already uses, so nothing new is needed in the database rules.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { Check, Loader2, Search } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFirestore, useUser } from "@/firebase";
import { useToast } from "@/hooks/use-toast";
import { invalidateRecommendationClientCache } from "@/hooks/use-recommendations";
import {
  mediaLabels,
  mediaSourceFields,
  type MediaItem,
  type MediaType,
} from "@/lib/media-model";
import { getUserMediaDocId, searchMedia } from "@/lib/media-service";
import { normalizeRecommendationPreferences } from "@/lib/recommendations/client";
import { RECOMMENDATION_GENRES } from "@/lib/recommendations/model";

// Music has no genre taxonomy for recommendations yet, so it is left out here.
const CATEGORIES: MediaType[] = ["movie", "tv", "anime", "game"];
const MAX_GENRES = 8;
const MAX_TITLES = 10;
const STEPS = ["What you enjoy", "Your genres", "Titles you loved"];

// useSearchParams needs a Suspense boundary for the production build.
export default function WelcomePage() {
  return (
    <Suspense fallback={null}>
      <WelcomeFlow />
    </Suspense>
  );
}

function WelcomeFlow() {
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const editing = useSearchParams().get("edit") === "1";
  const { toast } = useToast();

  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<MediaType[]>([]);
  const [interests, setInterests] = useState<Partial<Record<MediaType, string[]>>>({});
  const [loved, setLoved] = useState<Record<string, MediaItem>>({});
  const [activeCategory, setActiveCategory] = useState<MediaType>("movie");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MediaItem[]>([]);
  const [loadingTitles, setLoadingTitles] = useState(false);
  const [titlesError, setTitlesError] = useState("");

  // Guests sign in first; members who already answered go to the feed,
  // unless they came here on purpose to change their answers.
  useEffect(() => {
    if (isUserLoading) return;
    if (!user) {
      router.replace("/auth/login");
      return;
    }
    getDoc(doc(db, "users", user.uid, "private", "recommendations"))
      .then((snapshot) => {
        const saved = normalizeRecommendationPreferences(
          snapshot.exists() ? snapshot.data() : null,
        );
        if (saved.onboardingComplete && !editing) {
          router.replace("/feed");
          return;
        }
        const savedCategories = CATEGORIES.filter(
          (category) => saved.interests[category]?.length,
        );
        setInterests(saved.interests);
        setCategories(savedCategories);
        setReady(true);
      })
      .catch(() => setReady(true));
  }, [db, editing, isUserLoading, router, user]);

  // Popular titles (empty query) or search results for the open category.
  useEffect(() => {
    if (step !== 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingTitles(true);
      setTitlesError("");
      try {
        const items = await searchMedia(query.trim(), activeCategory);
        if (!cancelled)
          setResults(items.filter((item) => item.imageUrl).slice(0, 18));
      } catch {
        if (!cancelled) {
          setResults([]);
          setTitlesError("Titles could not load. You can skip this step.");
        }
      } finally {
        if (!cancelled) setLoadingTitles(false);
      }
    }, query ? 400 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [step, activeCategory, query]);

  const chosen = useMemo(
    () => (categories.length ? categories : CATEGORIES),
    [categories],
  );
  const lovedCount = Object.keys(loved).length;

  function toggleCategory(category: MediaType) {
    setCategories((current) =>
      current.includes(category)
        ? current.filter((value) => value !== category)
        : [...current, category],
    );
  }

  function toggleGenre(category: MediaType, genre: string) {
    setInterests((current) => {
      const list = current[category] || [];
      const next = list.includes(genre)
        ? list.filter((value) => value !== genre)
        : list.length < MAX_GENRES
          ? [...list, genre]
          : list;
      return { ...current, [category]: next };
    });
  }

  function toggleTitle(item: MediaItem) {
    const key = getUserMediaDocId(item);
    setLoved((current) => {
      if (current[key]) {
        const { [key]: _removed, ...rest } = current;
        return rest;
      }
      if (Object.keys(current).length >= MAX_TITLES) return current;
      return { ...current, [key]: item };
    });
  }

  function goTo(next: number) {
    if (next === 1 || next === 2) setActiveCategory(chosen[0]);
    if (next === 2) setQuery("");
    setStep(next);
  }

  async function finish() {
    if (!user || saving) return;
    setSaving(true);
    try {
      // Only genres of the categories the member picked are kept.
      const pickedInterests = Object.fromEntries(
        chosen
          .filter((category) => interests[category]?.length)
          .map((category) => [category, interests[category]]),
      );
      const preferenceRef = doc(db, "users", user.uid, "private", "recommendations");
      await runTransaction(db, async (transaction) => {
        const existing = await transaction.get(preferenceRef);
        const current = normalizeRecommendationPreferences(
          existing.exists() ? existing.data() : null,
        );
        const next = normalizeRecommendationPreferences({
          interests: pickedInterests,
          dismissedIds: current.dismissedIds,
          aiEnabled: current.aiEnabled,
          onboardingComplete: true,
        });
        transaction.set(preferenceRef, { ...next, updatedAt: serverTimestamp() });
      });

      // Loved titles become Completed favourites. Titles already in the
      // library are left exactly as the member saved them.
      await Promise.all(
        Object.entries(loved).map(async ([docId, item]) => {
          const ref = doc(db, "users", user.uid, "mediaLists", docId);
          if ((await getDoc(ref)).exists()) return;
          await setDoc(ref, {
            userId: user.uid,
            mediaItemId: item.id,
            status: "completed",
            favorite: true,
            title: item.title,
            posterUrl: item.imageUrl,
            mediaType: item.type,
            genres: (item.genres || []).slice(0, 10),
            ...mediaSourceFields(item),
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }),
      );

      invalidateRecommendationClientCache(user.uid, true);
      toast({ title: "You're all set. Your picks are ready." });
      router.replace("/feed");
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String(error.code).split("/").pop()
          : "unknown";
      toast({
        variant: "destructive",
        title: "Your answers could not be saved",
        description: `Please try again (${code}).`,
      });
      setSaving(false);
    }
  }

  if (!ready) {
    return (
      <div className="min-h-screen grid place-items-center bg-background" role="status" aria-label="Loading">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <BrandLogo className="h-12 w-auto" />
          <Button variant="ghost" disabled={saving} onClick={() => void finish()}>
            Skip for now
          </Button>
        </div>

        <ol className="grid grid-cols-3 gap-2" aria-label="Progress">
          {STEPS.map((label, index) => (
            <li key={label} aria-current={index === step ? "step" : undefined}>
              <div className={`h-1.5 rounded-full ${index <= step ? "bg-primary" : "bg-secondary"}`} />
              <p className={`mt-2 text-xs ${index === step ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                {index + 1}. {label}
              </p>
            </li>
          ))}
        </ol>

        <section className="rounded-3xl border bg-card p-6 shadow-sm space-y-5">
          {step === 0 && (
            <>
              <div>
                <h1 className="font-headline text-2xl font-bold">
                  {editing ? "Update your taste" : "Welcome to YML!"}
                </h1>
                <p className="mt-1 text-muted-foreground">
                  What do you enjoy? Pick as many as you like.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {CATEGORIES.map((category) => {
                  const selected = categories.includes(category);
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleCategory(category)}
                      className={`rounded-2xl border-2 p-4 text-left font-semibold transition-colors ${
                        selected ? "border-primary bg-primary/10" : "border-border hover:border-primary/50"
                      }`}
                    >
                      <span className="flex items-center justify-between">
                        {mediaLabels[category]}
                        {selected && <Check className="size-4 text-primary" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div>
                <h1 className="font-headline text-2xl font-bold">Pick a few genres you like</h1>
                <p className="mt-1 text-muted-foreground">
                  Up to {MAX_GENRES} in each category. Your ratings will fine-tune them later.
                </p>
              </div>
              <CategoryTabs categories={chosen} active={activeCategory} onChange={setActiveCategory}
                count={(category) => interests[category]?.length || 0} />
              <div className="flex flex-wrap gap-2">
                {RECOMMENDATION_GENRES[activeCategory].map((genre) => {
                  const selected = interests[activeCategory]?.includes(genre) || false;
                  return (
                    <Button
                      key={genre}
                      type="button"
                      size="sm"
                      variant={selected ? "default" : "outline"}
                      aria-pressed={selected}
                      className="rounded-full"
                      onClick={() => toggleGenre(activeCategory, genre)}
                    >
                      {genre}
                    </Button>
                  );
                })}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <h1 className="font-headline text-2xl font-bold">Tap a few titles you loved</h1>
                <p className="mt-1 text-muted-foreground">
                  Three is plenty. They are added to your library as completed favorites,
                  and you can remove them any time. {lovedCount}/{MAX_TITLES} selected.
                </p>
              </div>
              <CategoryTabs categories={chosen} active={activeCategory}
                onChange={(category) => { setActiveCategory(category); setQuery(""); }}
                count={(category) => Object.values(loved).filter((item) => item.type === category).length} />
              <div className="relative">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value.slice(0, 100))}
                  placeholder={`Search ${mediaLabels[activeCategory].toLowerCase()} you loved`}
                  className="pl-9"
                  aria-label={`Search ${mediaLabels[activeCategory]}`}
                />
              </div>
              {titlesError && <p role="alert" className="text-sm text-destructive">{titlesError}</p>}
              {loadingTitles ? (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6" role="status" aria-label="Loading titles">
                  {Array.from({ length: 12 }, (_, index) => (
                    <div key={index} className="aspect-[2/3] rounded-xl bg-secondary animate-pulse" />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {results.map((item) => {
                    const selected = Boolean(loved[getUserMediaDocId(item)]);
                    return (
                      <button
                        key={getUserMediaDocId(item)}
                        type="button"
                        aria-pressed={selected}
                        aria-label={item.title}
                        onClick={() => toggleTitle(item)}
                        className={`group relative overflow-hidden rounded-xl border-2 text-left ${
                          selected ? "border-primary" : "border-transparent"
                        }`}
                      >
                        <img src={item.imageUrl} alt="" loading="lazy"
                          className={`aspect-[2/3] w-full object-cover transition ${selected ? "opacity-70" : "group-hover:opacity-90"}`} />
                        {selected && (
                          <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground">
                            <Check className="size-4" />
                          </span>
                        )}
                        <span className="block truncate px-1 py-1 text-xs">{item.title}</span>
                      </button>
                    );
                  })}
                  {!results.length && !titlesError && (
                    <p className="col-span-full text-sm text-muted-foreground">No titles found. Try another search.</p>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        <div className="flex items-center justify-between gap-3">
          <Button variant="outline" disabled={step === 0 || saving} onClick={() => goTo(step - 1)}>
            Back
          </Button>
          {step < 2 ? (
            <Button onClick={() => goTo(step + 1)}>Next</Button>
          ) : (
            <Button disabled={saving} onClick={() => void finish()}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              Show my picks
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function CategoryTabs({
  categories,
  active,
  onChange,
  count,
}: {
  categories: MediaType[];
  active: MediaType;
  onChange: (category: MediaType) => void;
  count: (category: MediaType) => number;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Categories">
      {categories.map((category) => (
        <Button
          key={category}
          type="button"
          size="sm"
          variant={active === category ? "default" : "secondary"}
          aria-pressed={active === category}
          onClick={() => onChange(category)}
        >
          {mediaLabels[category]}
          {count(category) > 0 && <span className="ml-1 opacity-80">({count(category)})</span>}
        </Button>
      ))}
    </div>
  );
}
