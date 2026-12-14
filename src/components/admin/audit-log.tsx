"use client";

import Link from "next/link";
import { collection, limit, orderBy, query } from "firebase/firestore";
import { useCollection, useFirestore, useMemoFirebase } from "@/firebase";
import { Badge } from "@/components/ui/badge";
import { Author } from "@/components/social/author";
import type { AuditAction, AuditEntry } from "@/lib/moderation";
import { EmptyState, timeAgo } from "./shared";

const LABELS: Record<AuditAction, { text: string; tone: string }> = {
  report_resolved: { text: "Resolved a report", tone: "bg-emerald-100 text-emerald-900" },
  report_dismissed: { text: "Dismissed a report", tone: "bg-muted text-muted-foreground" },
  report_reopened: { text: "Reopened a report", tone: "bg-amber-100 text-amber-900" },
  content_removed: { text: "Removed content", tone: "bg-red-100 text-red-900" },
  user_suspended: { text: "Suspended a member", tone: "bg-red-100 text-red-900" },
  user_unsuspended: { text: "Lifted a suspension", tone: "bg-emerald-100 text-emerald-900" },
  admin_granted: { text: "Granted admin", tone: "bg-primary/10 text-primary" },
  admin_revoked: { text: "Revoked admin", tone: "bg-primary/10 text-primary" },
};

export function AuditLog() {
  const db = useFirestore();
  const logQuery = useMemoFirebase(
    () =>
      query(collection(db, "adminLogs"), orderBy("createdAt", "desc"), limit(200)),
    [db],
  );
  const { data, isLoading, error } = useCollection<Omit<AuditEntry, "id">>(logQuery);

  if (isLoading) return <p role="status">Loading audit log…</p>;
  if (error)
    return (
      <p role="alert" className="text-destructive">
        The audit log is unavailable.
      </p>
    );
  if (!data?.length)
    return <EmptyState>No moderation actions have been recorded yet.</EmptyState>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Append-only record of every moderation action. Entries cannot be edited
        or deleted, even by superadmins.
      </p>
      <ol className="divide-y rounded-2xl border bg-card">
        {data.map((entry) => {
          const label = LABELS[entry.action] ?? { text: entry.action, tone: "" };
          return (
            <li key={entry.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <Author userId={entry.actorId} />
                <Badge variant="outline" className={"border-transparent " + label.tone}>
                  {label.text}
                </Badge>
                {entry.targetUserId && entry.targetUserId !== entry.actorId && (
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    →
                    <Link
                      className="hover:text-primary hover:underline"
                      href={`/profile/${entry.targetUserId}`}
                    >
                      member
                    </Link>
                  </span>
                )}
                {entry.note && (
                  <span className="w-full text-sm italic text-muted-foreground">
                    “{entry.note}”
                  </span>
                )}
              </div>
              <time className="text-xs text-muted-foreground">{timeAgo(entry.createdAt)}</time>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
