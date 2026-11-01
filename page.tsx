"use client"

import { useState, useEffect } from 'react';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Search as SearchIcon, Film, Gamepad2, Music, Tv, Loader2, Sparkles, Filter } from 'lucide-react';
import { searchMedia, MediaItem } from '@/lib/media-service';
import Link from 'next/link';
import { MainNav } from '@/components/layout/main-nav';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default function SearchPage() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');

  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
      if (query.trim()) {
        setLoading(true);
        const data = await searchMedia(query);
        setResults(data);
        setLoading(false);
      } else {
        setResults([]);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [query]);

  const categories = [
    { id: 'all', label: 'All', icon: <Sparkles className="size-4" /> },
    { id: 'movie', label: 'Movies', icon: <Film className="size-4" /> },
    { id: 'tv', label: 'TV Shows', icon: <Tv className="size-4" /> },
    { id: 'anime', label: 'Anime', icon: <Sparkles className="size-4" /> },
  ];

  return (
    <div className="min-h-screen bg-background">
      <MainNav />
      <main className="md:pl-64 pb-20 md:pb-0">
        <div className="max-w-6xl mx-auto px-6 py-8 space-y-10">
          <header className="space-y-6">
            <h1 className="font-headline text-4xl font-bold tracking-tight">Discover</h1>
            
            <div className="flex flex-col md:flex-row gap-4 items-center">
              <div className="relative flex-1 w-full">
                <SearchIcon className="absolute left-5 top-1/2 -translate-y-1/2 size-5 text-muted-foreground/60" />
                <Input 
                  placeholder="Search for movies, TV shows, or people..." 
                  className="h-14 pl-14 pr-4 text-lg bg-white border-none shadow-xl shadow-primary/5 rounded-2xl w-full"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {loading && (
                  <Loader2 className="absolute right-5 top-1/2 -translate-y-1/2 size-5 animate-spin text-primary" />
                )}
              </div>
              <Button variant="outline" className="h-14 rounded-2xl px-6 gap-2 border-none shadow-xl shadow-primary/5 bg-white font-bold">
                <Filter className="size-4" />
                Filters
              </Button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={cn(
                    "flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold transition-all whitespace-nowrap",
                    selectedCategory === cat.id
                      ? "bg-primary text-white shadow-lg shadow-primary/20"
                      : "bg-white text-muted-foreground hover:bg-white/80 shadow-sm"
                  )}
                >
                  {cat.icon}
                  {cat.label}
                </button>
              ))}
            </div>
          </header>

          {!query && (
            <div className="space-y-10 animate-in fade-in duration-700">
              <section className="space-y-4">
                 <div className="flex items-center gap-2">
                    <Sparkles className="size-5 text-primary" />
                    <h2 className="text-xl font-bold">Trending Searches</h2>
                 </div>
                 <div className="flex flex-wrap gap-2">
                    {['Oppenheimer', 'Barbie', 'The Last of Us', 'Wednesday', 'Succession', 'The Bear'].map(term => (
                      <button 
                        key={term}
                        onClick={() => setQuery(term)}
                        className="px-4 py-2 bg-white rounded-xl text-xs font-bold hover:text-primary transition-colors shadow-sm"
                      >
                        {term}
                      </button>
                    ))}
                 </div>
              </section>

              <section className="space-y-6">
                <h2 className="text-2xl font-bold">Popular Right Now</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
                   {[1, 2, 3, 4, 5].map((i) => (
                     <div key={i} className="space-y-3 group cursor-pointer">
                        <div className="aspect-[2/3] rounded-[2rem] bg-gradient-to-br from-primary/10 to-accent/10 shadow-lg group-hover:scale-105 transition-all duration-300" />
                        <div>
                          <p className="font-bold text-sm truncate">Oppenheimer</p>
                          <p className="text-[10px] text-muted-foreground font-bold uppercase">2023 • 8.1</p>
                        </div>
                     </div>
                   ))}
                </div>
              </section>
            </div>
          )}

          {query && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6 animate-in fade-in duration-500">
              {results.length > 0 ? results.map((item) => (
                <Link href={`/media/${item.type}/${item.id}`} key={`${item.type}-${item.id}`}>
                   <div className="space-y-3 group">
                      <div className="relative aspect-[2/3] rounded-[2rem] overflow-hidden shadow-lg group-hover:shadow-2xl transition-all">
                        <img src={item.imageUrl} alt={item.title} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" />
                        <div className="absolute top-3 right-3">
                           <Badge className="bg-black/40 backdrop-blur-md border-none text-[8px] uppercase font-bold px-2 py-0.5">{item.type}</Badge>
                        </div>
                      </div>
                      <div className="px-1">
                        <p className="font-bold text-sm truncate group-hover:text-primary transition-colors">{item.title}</p>
                        <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider mt-0.5">{item.year || 'N/A'}</p>
                      </div>
                   </div>
                </Link>
              )) : !loading && (
                <div className="col-span-full py-20 text-center text-muted-foreground">
                  No results found for "{query}"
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
  return inputs.filter(Boolean).join(' ');
}
