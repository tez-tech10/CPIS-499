"use client";
import { mediaLabels } from "@/lib/media-model";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Film,
  Filter,
  Gamepad2,
  Loader2,
  Music,
  Search as SearchIcon,
  Sparkles,
  Tv,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MainNav } from "@/components/layout/main-nav";
import {
  searchMedia,
  type MediaItem,
  type SearchCategory,
} from "@/lib/media-service";

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MediaItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] =
    useState<SearchCategory>("all");

  useEffect(() => {
    let active = true;
    setResults([]);
    setError("");
    setLoading(true);
    const delayDebounceFn = setTimeout(async () => {
      {
        setLoading(true);
        try {
          const data = await searchMedia(query, selectedCategory);
          if (active) setResults(data);
        } catch {
          if (active) setError("Search is unavailable. Please try again.");
        } finally {
          if (active) setLoading(false);
        }
      }
    }, 500);

    return () => {
      active = false;
      clearTimeout(delayDebounceFn);
    };
  }, [query, selectedCategory]);

  const categories: Array<{
    id: SearchCategory;
    label: string;
    icon: ReactNode;
  }> = [
    { id: "all", label: "All", icon: <Sparkles className="size-4" /> },
    { id: "movie", label: "Movies", icon: <Film className="size-4" /> },
    { id: "tv", label: "TV Shows", icon: <Tv className="size-4" /> },
    { id: "anime", label: "Anime", icon: <Sparkles className="size-4" /> },
    { id: "game", label: "Games", icon: <Gamepad2 className="size-4" /> },
    { id: "music", label: "Music", icon: <Music className="size-4" /> },
  ];

  return (
    <div className="min-h-screen bg-background">
      <MainNav />
      <main className="md:pl-64 pb-20 md:pb-0">
        <div className="max-w-6xl mx-auto px-6 py-8 space-y-10">
          <header className="space-y-6">
            <h1 className="font-headline text-4xl font-bold tracking-tight">
              Discover
            </h1>

            <div className="flex flex-col md:flex-row gap-4 items-center">
              <div className="relative flex-1 w-full">
                <SearchIcon className="absolute left-5 top-1/2 -translate-y-1/2 size-5 text-muted-foreground/60" />
                <Input
                  placeholder="Search movies, TV shows, anime, games, or music..."
                  className="h-14 pl-14 pr-4 text-lg bg-card border-none shadow-xl shadow-primary/5 rounded-2xl w-full"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {loading && (
                  <Loader2 className="absolute right-5 top-1/2 -translate-y-1/2 size-5 animate-spin text-primary" />
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  aria-pressed={selectedCategory === cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={cn(
                    "flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold transition-[color,background-color,border-color,box-shadow,transform,opacity] whitespace-nowrap",
                    selectedCategory === cat.id
                      ? "bg-primary text-white shadow-lg shadow-primary/20"
                      : "bg-card text-muted-foreground hover:bg-white/80 shadow-sm",
                  )}
                >
                  {cat.icon}
                  {cat.label}
                </button>
              ))}
            </div>
          </header>

          {!query && (
            <div className="text-muted-foreground">
              Browse popular titles across all five categories, or search for a
              favorite.
            </div>
          )}

          {error && <p role="alert">{error}</p>}
          {!error && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6 animate-in fade-in duration-500">
              {results.length > 0
                ? results.map((item) => (
                    <Link
                      href={`/media/${item.type}/${encodeURIComponent(item.id)}`}
                      key={`${item.type}-${item.id}`}
                    >
                      <div className="space-y-3 group">
                        <div className="relative aspect-[2/3] rounded-2xl overflow-hidden shadow-lg group-hover:shadow-2xl transition-[color,background-color,border-color,box-shadow,transform,opacity] bg-muted">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                            />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center px-4 text-center text-xs font-bold text-muted-foreground">
                              {item.title}
                            </div>
                          )}
                          <div className="absolute top-3 right-3">
                            <Badge className="bg-black/40 backdrop-blur-md border-none text-[11px] font-semibold px-2 py-0.5">
                              {mediaLabels[item.type]}
                            </Badge>
                          </div>
                        </div>
                        <div className="px-1">
                          <p className="font-bold text-sm truncate group-hover:text-primary transition-colors">
                            {item.title}
                          </p>
                          <p className="text-xs text-muted-foreground font-medium mt-0.5">
                            {item.year || "N/A"}
                          </p>
                        </div>
                      </div>
                    </Link>
                  ))
                : !loading && (
                    <div className="col-span-full py-20 text-center text-muted-foreground">
                      No results found for “{query}”
                    </div>
                  )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function cn(...inputs: any[]) {
  return inputs.filter(Boolean).join(" ");
}
