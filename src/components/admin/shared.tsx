"use client";

import { formatDistanceToNow } from "date-fns";
import type { Timestamp } from "firebase/firestore";
import { Badge } from "@/components/ui/badge";
import type { ReportStatus, StaffRole } from "@/lib/moderation";

export function timeAgo(value?: Timestamp | null) {
  const date = value?.toDate?.();
  return date ? formatDistanceToNow(date, { addSuffix: true }) : "just now";
}

export function RoleBadge({ role }: { role: StaffRole }) {
  return role === "superadmin" ? (
    <Badge className="bg-primary text-primary-foreground hover:bg-primary">
      Superadmin
    </Badge>
  ) : (
    <Badge>Admin</Badge>
  );
}

export function StatusBadge({ status }: { status: ReportStatus }) {
  const styles: Record<ReportStatus, string> = {
    open: "bg-amber-100 text-amber-900 hover:bg-amber-100",
    resolved: "bg-emerald-100 text-emerald-900 hover:bg-emerald-100",
    dismissed: "bg-muted text-muted-foreground hover:bg-muted",
  };
  return (
    <Badge className={styles[status]}>
      {status[0].toUpperCase() + status.slice(1)}
    </Badge>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: number | null;
  hint?: string;
  tone?: "default" | "warning";
}) {
  return (
    <div
      className={
        "rounded-2xl border bg-card p-5 " +
        (tone === "warning" && value ? "border-amber-300 bg-amber-50" : "")
      }
    >
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">
        {value === null ? "—" : value.toLocaleString()}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
      {children}
    </div>
  );
}
