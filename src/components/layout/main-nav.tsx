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
      <nav className="fixed top-0 left-0 h-screen w-64 bg-secondary border-r z-50 p-6 hidden md:flex flex-col">
        <Link href="/feed" className="mb-10 block px-2" aria-label="YourMediaList home">
          <BrandLogo className="h-20 w-auto" priority />
        </Link>

        <ul className="flex-1 space-y-2">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.label === 'Profile' && pathname.startsWith('/profile/'));
            const Icon = item.icon;
            return (
              <li key={item.label}>
                <Button asChild
                    variant="ghost"
                    className={cn(
                      "w-full justify-start gap-3 rounded-2xl h-12 px-4 transition-all duration-200",
                      isActive 
                        ? "bg-white text-primary font-bold shadow-sm" 
                        : "text-muted-foreground hover:bg-white/50 hover:text-foreground"
                    )}
                  >
                    <Link href={item.href} aria-current={isActive ? "page" : undefined}><Icon className={cn("size-5", isActive && "text-primary")} />
                    <span>{item.label}</span></Link>
                  </Button>
              </li>
            );
          })}
        </ul>

        <div className="mt-auto pt-6 border-t border-border/50">
          {user ? (
            <div className="flex items-center gap-3 p-3 mb-4 rounded-2xl bg-white/50">
              <Avatar className="size-10 border-2 border-white shadow-sm">
                <AvatarImage src={profileAvatar} />
                <AvatarFallback>
                  {profileName[0]?.toUpperCase() || ""}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 overflow-hidden">
                <p className="text-sm font-bold truncate">{profileName}</p>
                <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{role === 'superadmin' ? 'Superadmin' : role === 'admin' ? 'Admin' : 'Member'}</p>
              </div>
              <Button variant="ghost" size="icon" className="rounded-full size-8" aria-label="Sign out" onClick={handleLogout}>
                <LogOut className="size-4 text-muted-foreground" />
              </Button>
            </div>
          ) : (
            <Button asChild className="w-full rounded-2xl font-bold"><Link href="/auth/login">Log In</Link></Button>
          )}
        </div>
      </nav>

      {/* Bottom Nav for Mobile */}
      <nav className="fixed bottom-0 left-0 w-full h-16 bg-card border-t z-50 flex items-center justify-around md:hidden px-4">
        {navItems.map((item) => {
          const isActive = pathname === item.href || (item.label === 'Profile' && pathname.startsWith('/profile/'));
          const Icon = item.icon;
          return (
            <Link aria-label={item.label} key={item.label} href={item.href} className={cn(
              "p-2 rounded-2xl transition-colors",
              isActive ? "text-primary bg-primary/10" : "text-muted-foreground"
            )}>
              <Icon className="size-6" />
            </Link>
          );
        })}
      </nav>
    </>
  );
}
