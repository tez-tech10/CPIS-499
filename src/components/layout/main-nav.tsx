"use client"

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { doc } from 'firebase/firestore';
import { Home, Search, List, User, LogOut, Settings, Shield } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useAuth, useDoc, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { signOut } from 'firebase/auth';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { BrandLogo } from '@/components/layout/brand-logo';
import { useStaffRole } from '@/hooks/use-moderation';

export function MainNav() {
  const pathname = usePathname();
  const router = useRouter();
  const auth = useAuth();
  const db = useFirestore();
  const { user } = useUser();
  const profileHref = user ? `/profile/${user.uid}` : '/profile/me';
  const profileRef = useMemoFirebase(() => (user ? doc(db, 'users', user.uid) : null), [db, user]);
  const { data: profile } = useDoc<{ avatarUrl?: string; username?: string }>(profileRef);
  const profileName = profile?.username || user?.displayName || user?.email?.split('@')[0] || 'User';
  const profileAvatar = profile?.avatarUrl || user?.photoURL || undefined;

  const { role } = useStaffRole();

  const navItems = [
    { label: 'Home', href: '/feed', icon: Home },
    { label: 'Search', href: '/search', icon: Search },
    { label: 'My Lists', href: '/lists', icon: List },
    { label: 'Profile', href: profileHref, icon: User },
    { label: 'Settings', href: '/settings', icon: Settings },
    ...(role ? [{ label: 'Admin', href: '/admin', icon: Shield }] : []),
  ];

  const handleLogout = async () => {
    await signOut(auth);
    router.push('/');
  };

  return (
    <>
      {/* Sidebar for Desktop */}
      <nav aria-label="Main" className="fixed top-0 left-0 h-screen w-64 bg-card border-r z-50 p-5 hidden md:flex flex-col">
        <Link href="/feed" className="mb-8 block px-3" aria-label="YourMediaList home">
          <BrandLogo className="h-14 w-auto" priority />
        </Link>

        <ul className="flex-1 space-y-1">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.label === 'Profile' && pathname.startsWith('/profile/'));
            const Icon = item.icon;
            return (
              <li key={item.label}>
                <Button asChild
                    variant="ghost"
                    className={cn(
                      "w-full justify-start gap-3 rounded-xl h-11 px-3 transition-colors",
                      isActive
                        ? "bg-secondary text-primary font-semibold hover:bg-secondary hover:text-primary"
                        : "text-muted-foreground font-medium hover:bg-secondary/70 hover:text-foreground"
                    )}
                  >
                    <Link href={item.href} aria-current={isActive ? "page" : undefined}><Icon className={cn("size-5", isActive && "text-primary")} />
                    <span>{item.label}</span></Link>
                  </Button>
              </li>
            );
          })}
        </ul>

        <div className="mt-auto pt-5 border-t">
          {user ? (
            <div className="flex items-center gap-3 p-2 rounded-xl">
              <Avatar className="size-10 border">
                <AvatarImage src={profileAvatar} />
                <AvatarFallback>
                  {profileName[0]?.toUpperCase() || ""}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 overflow-hidden">
                <p className="text-sm font-semibold truncate">{profileName}</p>
                <p className="text-xs text-muted-foreground font-medium">{role === 'superadmin' ? 'Superadmin' : role === 'admin' ? 'Admin' : 'Member'}</p>
              </div>
              <Button variant="ghost" size="icon" className="rounded-full size-8" aria-label="Sign out" onClick={handleLogout}>
                <LogOut className="size-4 text-muted-foreground" />
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Button asChild className="w-full rounded-xl font-semibold"><Link href="/auth/signup">Create account</Link></Button>
              <Button asChild variant="outline" className="w-full rounded-xl font-semibold"><Link href="/auth/login">Sign in</Link></Button>
            </div>
          )}
        </div>
      </nav>

      {/* Bottom Nav for Mobile */}
      <nav aria-label="Main" className="fixed bottom-0 left-0 w-full h-16 bg-card/95 backdrop-blur border-t z-50 flex items-stretch justify-around md:hidden px-2 pb-[env(safe-area-inset-bottom)]">
        {navItems.map((item) => {
          const isActive = pathname === item.href || (item.label === 'Profile' && pathname.startsWith('/profile/'));
          const Icon = item.icon;
          return (
            <Link key={item.label} href={item.href} aria-current={isActive ? "page" : undefined} className={cn(
              "flex min-w-14 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[11px] font-medium transition-colors",
              isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
            )}>
              <Icon className="size-5" aria-hidden="true" />
              <span>{item.label === 'My Lists' ? 'Lists' : item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
