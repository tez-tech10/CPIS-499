"use client";

import { doc } from "firebase/firestore";
import { useDoc, useFirestore, useMemoFirebase, useUser } from "@/firebase";
import type { StaffRole } from "@/lib/moderation";

/** The signed-in member's staff role, if any. Security rules are the real
 * gate; this only decides which controls to show. */
export function useStaffRole() {
  const db = useFirestore();
  const { user, isUserLoading } = useUser();
  const ref = useMemoFirebase(
    () => (user ? doc(db, "roles", user.uid) : null),
    [db, user?.uid],
  );
  const { data, isLoading } = useDoc<{ role?: StaffRole }>(ref);
  const role =
    data?.role === "admin" || data?.role === "superadmin" ? data.role : null;
  return {
    role,
    isStaff: !!role,
    isSuperadmin: role === "superadmin",
    isLoading: isUserLoading || (!!user && isLoading),
  };
}

/** Whether the signed-in member is currently suspended. */
export function useOwnSuspension() {
  const db = useFirestore();
  const { user } = useUser();
  const ref = useMemoFirebase(
    () => (user ? doc(db, "suspensions", user.uid) : null),
    [db, user?.uid],
  );
  const { data } = useDoc<{ reason?: string }>(ref);
  return data ? { suspended: true, reason: data.reason || "" } : { suspended: false, reason: "" };
}
