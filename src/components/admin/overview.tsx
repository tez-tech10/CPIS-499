"use client";

import { useEffect, useState } from "react";
import {
  collection,
  getCountFromServer,
  query,
  where,
  type Query,
} from "firebase/firestore";
import { useFirestore } from "@/firebase";
import { StatCard } from "./shared";

type Counts = {
  members: number | null;
  posts: number | null;
  reviews: number | null;
  openReports: number | null;
  totalReports: number | null;
  suspended: number | null;
};

const empty: Counts = {
  members: null,
  posts: null,
  reviews: null,
  openReports: null,
  totalReports: null,
  suspended: null,
};

export function AdminOverview({
  onOpenReports,
}: {
  onOpenReports: () => void;
}) {
  const db = useFirestore();
  const [counts, setCounts] = useState<Counts>(empty);

  useEffect(() => {
    let cancelled = false;
    // Server-side aggregation: counts without downloading every document.
    const sources: Record<keyof Counts, Query> = {
      members: collection(db, "users"),
      posts: collection(db, "posts"),
      reviews: collection(db, "reviews"),
      openReports: query(
        collection(db, "reports"),
        where("status", "==", "open"),
      ),
      totalReports: collection(db, "reports"),
      suspended: collection(db, "suspensions"),
    };
    for (const [key, source] of Object.entries(sources))
      getCountFromServer(source)
        .then((snapshot) => {
          if (!cancelled)
            setCounts((current) => ({
              ...current,
              [key]: snapshot.data().count,
            }));
        })
        .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [db]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="Members" value={counts.members} />
        <StatCard label="Posts" value={counts.posts} />
        <StatCard label="Reviews" value={counts.reviews} />
        <StatCard
          label="Open reports"
          value={counts.openReports}
          tone="warning"
          hint="Waiting for a moderator"
        />
        <StatCard label="Reports (all time)" value={counts.totalReports} />
        <StatCard label="Suspended members" value={counts.suspended} />
      </div>
      {!!counts.openReports && (
        <button
          onClick={onOpenReports}
          className="w-full rounded-2xl bg-primary p-5 text-left text-primary-foreground shadow-lg transition hover:opacity-90"
        >
          <p className="text-lg font-bold">
            {counts.openReports} report{counts.openReports === 1 ? "" : "s"}{" "}
            need review
          </p>
          <p className="text-sm opacity-80">Open the reports queue →</p>
        </button>
      )}
      <div className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground space-y-2">
        <p className="font-semibold text-foreground">How moderation works</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Members report posts, comments, replies, reviews or profiles.</li>
          <li>
            Moderators review each report and either remove the content,
            suspend the member, resolve it with no action, or dismiss it.
          </li>
          <li>
            Every action is written to an append-only audit log in the same
            atomic transaction. Superadmins can review the log.
          </li>
          <li>
            All of this is enforced by Firestore security rules, not only by
            this page.
          </li>
        </ol>
      </div>
    </div>
  );
}
