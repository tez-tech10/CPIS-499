import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Sparkles, ArrowRight } from 'lucide-react';
import { BrandLogo } from '@/components/layout/brand-logo';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background hero-gradient overflow-hidden">
      <header className="fixed top-0 w-full z-50 px-6 py-4 flex justify-between items-center max-w-7xl mx-auto left-0 right-0">
        <Link href="/" aria-label="YourMediaList home">
          <BrandLogo className="h-16 w-auto" priority />
        </Link>
        <div className="flex gap-4 items-center">
          <Link href="/auth/login" className="text-sm font-semibold hover:text-primary transition-colors">
            Sign In
          </Link>
          <Link href="/auth/signup">
            <Button className="rounded-full px-6 font-bold shadow-md">Get Started</Button>
          </Link>
        </div>
      </header>

      <main className="relative flex flex-col items-center justify-center px-4 text-center pt-32 pb-20">
        <div className="max-w-4xl mx-auto space-y-10 relative z-10">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary/10 text-primary text-sm font-bold border border-primary/20 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <Sparkles className="size-4" />
            Track movies, TV, anime, games, and music
          </div>
          
          <h1 className="font-headline text-6xl md:text-8xl font-bold tracking-tight leading-[1.1] animate-in fade-in slide-in-from-bottom-4 duration-700">
            Track Every Show,<br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-accent">Discover What’s Next</span>
          </h1>
          
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed animate-in fade-in slide-in-from-bottom-6 duration-1000">
            Your personal media companion. Track what you’re watching, rate favorites, and connect with friends who share your taste.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-6 animate-in fade-in slide-in-from-bottom-8 duration-1000">
            <Link href="/auth/signup">
              <Button size="lg" className="h-14 px-10 text-lg font-bold rounded-full shadow-xl shadow-primary/25 hover:scale-105 transition-all">
                Start Tracking Free
              </Button>
            </Link>
            <Button asChild size="lg" variant="outline" className="h-14 px-10 text-lg font-bold rounded-full border-2 hover:bg-secondary">
              <Link href="/feed">Explore as Guest</Link>
            </Button>
          </div>
        </div>

        {/* Floating elements decoration */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-6xl aspect-square pointer-events-none opacity-20">
          <div className="absolute top-0 right-0 size-96 bg-primary rounded-full blur-[120px]" />
          <div className="absolute bottom-0 left-0 size-96 bg-accent rounded-full blur-[120px]" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-6xl mx-auto mt-32 px-4">
          <FeatureCard 
            icon={<Sparkles className="size-6" />}
            title="Rate Favorites"
            description="Keep a clean record of what you loved."
          />
          <FeatureCard 
            icon={<ArrowRight className="size-6" />}
            title="Track Progress"
            description="Never lose your place in any series or game."
          />
          <FeatureCard 
            icon={<Sparkles className="size-6" />}
            title="Social Features"
            description="Share reviews and stay updated with friends."
          />
        </div>
      </main>

      <footer className="w-full p-8 text-muted-foreground text-sm text-center border-t border-primary/5">
        &copy; {new Date().getFullYear()} YourMediaList. Designed for media lovers.
      </footer>
    </div>
  );
}

function FeatureCard({ icon, title, description }: { icon: React.ReactNode, title: string, description: string }) {
  return (
    <div className="p-8 rounded-[2.5rem] bg-white shadow-xl shadow-primary/5 border border-primary/5 flex flex-col items-start text-left gap-4 hover:translate-y-[-4px] transition-transform">
      <div className="size-12 bg-primary/10 rounded-2xl flex items-center justify-center text-primary">
        {icon}
      </div>
      <h3 className="text-xl font-bold">{title}</h3>
      <p className="text-muted-foreground leading-relaxed">{description}</p>
    </div>
  );
}
