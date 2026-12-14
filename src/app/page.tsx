import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ListChecks, Star, Users } from 'lucide-react';
import { BrandLogo } from '@/components/layout/brand-logo';
import { mediaLabels, type MediaType } from '@/lib/media-model';

const CATEGORIES: MediaType[] = ['movie', 'tv', 'anime', 'game', 'music'];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background hero-gradient flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-6 py-4 flex justify-between items-center">
        <Link href="/" aria-label="YourMediaList home">
          <BrandLogo className="h-14 w-auto" priority />
        </Link>
        <nav className="flex gap-2 items-center" aria-label="Account">
          <Button asChild variant="ghost" className="rounded-full font-semibold">
            <Link href="/auth/login">Sign in</Link>
          </Button>
          <Button asChild className="rounded-full px-5 font-semibold">
            <Link href="/auth/signup">Get started</Link>
          </Button>
        </nav>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6">
        <section className="pt-16 pb-20 md:pt-24 md:pb-28 text-center">
          <h1 className="font-headline text-5xl sm:text-6xl md:text-7xl font-bold tracking-tight leading-[1.05] max-w-4xl mx-auto">
            Track every show.
            <span className="block text-primary">Discover what’s next.</span>
          </h1>

          <p className="mt-6 text-lg md:text-xl text-muted-foreground max-w-xl mx-auto">
            One place for everything you watch, play and listen to.
          </p>

          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button asChild size="lg" className="h-12 px-8 text-base font-semibold rounded-full shadow-lg shadow-primary/20">
              <Link href="/auth/signup">Start tracking free</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 px-8 text-base font-semibold rounded-full bg-card">
              <Link href="/feed">Explore as guest</Link>
            </Button>
          </div>

          <ul className="mt-10 flex flex-wrap justify-center gap-2" aria-label="What you can track">
            {CATEGORIES.map((category) => (
              <li key={category} className="rounded-full border bg-card px-4 py-1.5 text-sm text-muted-foreground">
                {mediaLabels[category]}
              </li>
            ))}
          </ul>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-24" aria-label="Features">
          <FeatureCard
            icon={<ListChecks className="size-5" />}
            title="Keep your place"
            description="Planned, watching, completed: one library for every series, film, game and album."
          />
          <FeatureCard
            icon={<Star className="size-5" />}
            title="Rate and review"
            description="Score titles out of 5 stars or 10 and see what the community thinks."
          />
          <FeatureCard
            icon={<Users className="size-5" />}
            title="Picks from people like you"
            description="Follow friends and get recommendations shaped by your own ratings."
          />
        </section>
      </main>

      <footer className="w-full border-t">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col sm:flex-row gap-2 justify-between text-sm text-muted-foreground">
          <span>&copy; {new Date().getFullYear()} YourMediaList</span>
          <span>Media data from TMDB, RAWG and Apple iTunes</span>
        </div>
      </footer>
    </div>
  );
}

function FeatureCard({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className="p-6 rounded-2xl bg-card border flex flex-col items-start text-left gap-3">
      <div className="size-10 bg-secondary rounded-xl flex items-center justify-center text-primary" aria-hidden="true">
        {icon}
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground leading-relaxed">{description}</p>
    </div>
  );
}
