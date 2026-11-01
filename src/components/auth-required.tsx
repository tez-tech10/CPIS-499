"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useUser } from "@/firebase";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const AuthenticationContext = createContext<() => boolean>(() => false);

export function AuthenticationProvider({ children }: { children: ReactNode }) {
  const { user, isUserLoading } = useUser();
  const [open, setOpen] = useState(false);
  // One guard for every write entry point. Firestore rules independently authorize writes.
  const requireAuthentication = useCallback(() => {
    if (user) return true;
    if (!isUserLoading) setOpen(true);
    return false;
  }, [user, isUserLoading]);
  return (
    <AuthenticationContext.Provider value={requireAuthentication}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Join YML to do that</DialogTitle>
            <DialogDescription>
              Create an account or sign in to rate media, build your lists,
              follow users, and join the conversation.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-3">
            <Button asChild onClick={() => setOpen(false)}>
              <Link href="/auth/signup">Sign Up</Link>
            </Button>
            <Button asChild variant="outline" onClick={() => setOpen(false)}>
              <Link href="/auth/login">Sign In</Link>
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AuthenticationContext.Provider>
  );
}

export const useRequireAuthentication = () => useContext(AuthenticationContext);
