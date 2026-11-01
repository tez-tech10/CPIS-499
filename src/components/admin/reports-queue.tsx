"use client";

import { useState } from "react";
import Link from "next/link";
import {
  collection,
  doc,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { ExternalLink, ShieldOff, Trash2 } from "lucide-react";
import {
  useCollection,
  useDoc,
  useFirestore,
  useMemoFirebase,
  useUser,
} from "@/firebase";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Author } from "@/components/social/author";
import { useToast } from "@/hooks/use-toast";
import {
  REPORT_REASONS,
  TARGET_LABELS,
  dismissReport,
  removeContent,
  reopenReport,
  resolveReport,
  suspendUser,
  targetHref,
  type Report,
  type ReportStatus,
} from "@/lib/moderation";
import { EmptyState, StatusBadge, timeAgo } from "./shared";

export function ReportsQueue() {
  const db = useFirestore();
  const [status, setStatus] = useState<ReportStatus>("open");
  const reportsQuery = useMemoFirebase(
    () =>
      query(
        collection(db, "reports"),
        where("status", "==", status),
        orderBy("createdAt", "desc"),
        limit(100),
      ),
    [db, status],
  );
  const { data, isLoading, error } = useCollection<Omit<Report, "id">>(
    reportsQuery,
  );

  return (
    <div className="space-y-5">
      <Tabs value={status} onValueChange={(v) => setStatus(v as ReportStatus)}>
        <TabsList>
          <TabsTrigger value="open">Open</TabsTrigger>
          <TabsTrigger value="resolved">Resolved</TabsTrigger>
          <TabsTrigger value="dismissed">Dismissed</TabsTrigger>
        </TabsList>
      </Tabs>
      {isLoading ? (
        <p role="status">Loading reports…</p>
      ) : error ? (
        <p role="alert" className="text-destructive">
          Reports are unavailable. If this is a new deployment, the Firestore
          index for reports may still be building.
        </p>
      ) : !data?.length ? (
        <EmptyState>
          {status === "open"
            ? "No open reports. The community is behaving. 🎉"
            : `No ${status} reports.`}
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {data.map((report) => (
            <ReportCard key={report.id} report={report as Report} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReportCard({ report }: { report: Report }) {
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // Load the reported item live, so moderators see what exists now.
  const targetRef = useMemoFirebase(
    () => doc(db, report.targetPath),
    [db, report.targetPath],
  );
  const target = useDoc<{ content?: string; username?: string; bio?: string }>(
    targetRef,
  );
  const suspensionRef = useMemoFirebase(
    () => doc(db, "suspensions", report.targetOwnerId),
    [db, report.targetOwnerId],
  );
  const suspension = useDoc(suspensionRef);
  const href = targetHref(report.targetType, report.targetPath);
  const exists = !!target.data;
  const isUserReport = report.targetType === "user";

  async function run(key: string, action: () => Promise<void>, done: string) {
    if (!user) return;
    setBusy(key);
    try {
      await action();
      toast({ title: done });
    } catch {
      toast({
        variant: "destructive",
        title: "That action could not be completed",
        description: "Check your connection and permissions, then try again.",
      });
    } finally {
      setBusy(null);
    }
  }

  const liveText = isUserReport
    ? `${target.data?.username || ""}${target.data?.bio ? " — " + target.data.bio : ""}`
    : target.data?.content;

  return (
    <article className="rounded-3xl border bg-card p-5 space-y-4">
      <header className="flex flex-wrap items-center gap-2">
        <StatusBadge status={report.status} />
        <Badge variant="outline">{TARGET_LABELS[report.targetType]}</Badge>
        <Badge variant="secondary">{REPORT_REASONS[report.reason]}</Badge>
        <span className="ml-auto text-xs text-muted-foreground">
          Reported {timeAgo(report.createdAt)}
        </span>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Reported member
          </p>
          <div className="flex items-center gap-2">
            <Author userId={report.targetOwnerId} />
            {suspension.data && <Badge variant="destructive">Suspended</Badge>}
          </div>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Reported by
          </p>
          <Author userId={report.reporterId} />
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {isUserReport ? "Profile" : "Content"}{" "}
          {!target.isLoading &&
            (exists ? (
              <span className="normal-case text-emerald-700">· still live</span>
            ) : (
              <span className="normal-case text-muted-foreground">
                · already removed
              </span>
            ))}
        </p>
        <p className="whitespace-pre-wrap break-words rounded-2xl bg-secondary p-4 text-sm">
          {liveText || report.preview || "(no text)"}
        </p>
        {href && exists && (
          <Link
            href={href}
            target="_blank"
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            Open in app <ExternalLink className="size-3" />
          </Link>
        )}
      </div>

      {report.details && (
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Reporter&apos;s note
          </p>
          <p className="text-sm">{report.details}</p>
        </div>
      )}

      {report.status === "open" ? (
        <div className="space-y-3 border-t pt-4">
          <Input
            aria-label="Moderator note"
            placeholder="Moderator note (optional, saved to the audit log)"
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {!isUserReport && exists && (
              <Button
                variant="destructive"
                disabled={!!busy}
                onClick={() =>
                  run(
                    "remove",
                    () =>
                      removeContent(
                        db,
                        user!.uid,
                        {
                          path: report.targetPath,
                          ownerId: report.targetOwnerId,
                        },
                        report,
                        note,
                      ),
                    "Content removed and report resolved",
                  )
                }
              >
                <Trash2 className="size-4" />
                {busy === "remove" ? "Removing…" : "Remove content"}
              </Button>
            )}
            {!suspension.data && (
              <Button
                variant="outline"
                className="border-destructive text-destructive hover:bg-destructive/10"
                disabled={!!busy}
                onClick={() =>
                  run(
                    "suspend",
                    () =>
                      suspendUser(
                        db,
                        user!.uid,
                        report.targetOwnerId,
                        note || REPORT_REASONS[report.reason],
                        report,
                      ),
                    "Member suspended and report resolved",
                  )
                }
              >
                <ShieldOff className="size-4" />
                {busy === "suspend" ? "Suspending…" : "Suspend member"}
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() =>
                run(
                  "resolve",
                  () => resolveReport(db, user!.uid, report, note),
                  "Report marked resolved",
                )
              }
            >
              Mark resolved
            </Button>
            <Button
              variant="ghost"
              disabled={!!busy}
              onClick={() =>
                run(
                  "dismiss",
                  () => dismissReport(db, user!.uid, report, note),
                  "Report dismissed",
                )
              }
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : (
        <footer className="flex flex-wrap items-center gap-3 border-t pt-4 text-sm">
          <span className="text-muted-foreground">
            {report.status === "resolved" ? "Resolved" : "Dismissed"}{" "}
            {timeAgo(report.resolvedAt)}
            {report.action && report.action !== "none" && (
              <> · {report.action === "content_removed" ? "content removed" : "member suspended"}</>
            )}
          </span>
          {report.resolvedBy && (
            <span className="flex items-center gap-2">
              by <Author userId={report.resolvedBy} />
            </span>
          )}
          {report.resolutionNote && (
            <span className="w-full italic text-muted-foreground">
              “{report.resolutionNote}”
            </span>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            disabled={!!busy}
            onClick={() =>
              run(
                "reopen",
                () => reopenReport(db, user!.uid, report),
                "Report reopened",
              )
            }
          >
            Reopen
          </Button>
        </footer>
      )}
    </article>
  );
}
