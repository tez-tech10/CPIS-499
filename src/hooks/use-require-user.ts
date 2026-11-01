"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/firebase";

export function useRequireUser(redirectTo = "/auth/login") {
  const router = useRouter();
  const authState = useUser();
  const { user, isUserLoading } = authState;

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(redirectTo);
    }
  }, [isUserLoading, redirectTo, router, user]);

  return {
    ...authState,
    isRedirecting: !isUserLoading && !user,
  };
}
