"use client";

import { useMemo, useReducer, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import {
  BarChart3,
  Flag,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  RotateCcw,
  ScrollText,
  Search,
  ShieldCheck,
  ShieldOff,
  ShieldPlus,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { CategoryBars, DailyBars } from "@/components/admin/analytics";
import { EmptyState, RoleBadge, StatCard, StatusBadge } from "@/components/admin/shared";
import { REPORT_REASONS, TARGET_LABELS, type ReportStatus } from "@/lib/moderation";
import type { DemoDataset, DemoMember, DemoReport } from "@/lib/admin-demo/sample-data";
import { demoReducer, initialDemoState, type DemoAction } from "@/lib/admin-demo/demo-state";

type Section = "overview" | "analytics" | "reports" | "members" | "audit";

const ago = (iso?: string) =>
  iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : "just now";

const AUDIT_LABELS: Record<string, { text: string; tone: string }> = {
  report_resolved: { text: "Resolved a report", tone: "bg-emerald-100 text-emerald-900" },
  report_dismissed: { text: "Dismissed a report", tone: "bg-muted text-muted-foreground" },
  report_reopened: { text: "Reopened a report", tone: "bg-amber-100 text-amber-900" },
  content_removed: { text: "Removed content", tone: "bg-red-100 text-red-900" },
  user_suspended: { text: "Suspended a member", tone: "bg-red-100 text-red-900" },
  user_unsuspended: { text: "Lifted a suspension", tone: "bg-emerald-100 text-emerald-900" },
  admin_granted: { text: "Granted admin", tone: "bg-primary/10 text-primary" },
  admin_revoked: { text: "Revoked admin", tone: "bg-primary/10 text-primary" },
};

export function DemoAdminPanel({
  data,
  onLogout,
}: {
  data: DemoDataset;
  onLogout: () => void;
}) {
  const [state, dispatchRaw] = useReducer(demoReducer, data, initialDemoState);
  const [section, setSection] = useState<Section>("overview");
  const { toast } = useToast();
  const dispatch = (action: DemoAction, message?: string) => {
    dispatchRaw(action);
    if (message) toast({ title: message });
  };
  const memberById = useMemo(
    () => new Map(state.members.map((member) => [member.id, member])),
    [state.members],
  );
  const openReports = state.reports.filter((report) => report.status === "open").length;
  const suspended = state.members.filter((member) => member.suspended).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-3xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:flex-row sm:items-center">
        <FlaskConical className="size-5 shrink-0" />
        <p className="flex-1 text-sm">
          <b>Demo mode · sample data.</b> Everything works as in the real panel, but
          actions are simulated and nothing touches the live database. Reload or
          press Reset to start over.
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="bg-white" onClick={() => dispatch({ type: "reset", data }, "Demo data reset")}>
            <RotateCcw className="size-4" /> Reset
          </Button>
          <Button size="sm" variant="outline" className="bg-white" onClick={onLogout}>
            <LogOut className="size-4" /> Log out
          </Button>
        </div>
      </div>

      <Tabs value={section} onValueChange={(value) => setSection(value as Section)} className="space-y-6">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="overview" className="gap-2"><LayoutDashboard className="size-4" /> Overview</TabsTrigger>
          <TabsTrigger value="analytics" className="gap-2"><BarChart3 className="size-4" /> Analytics</TabsTrigger>
          <TabsTrigger value="reports" className="gap-2">
            <Flag className="size-4" /> Reports
            {openReports > 0 && <Badge className="ml-1 h-5 px-1.5">{openReports}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="members" className="gap-2"><Users className="size-4" /> Members</TabsTrigger>
          <TabsTrigger value="audit" className="gap-2"><ScrollText className="size-4" /> Audit log</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <Overview data={data} openReports={openReports} suspended={suspended} onOpenReports={() => setSection("reports")} />
        </TabsContent>
        <TabsContent value="analytics">
          <Analytics data={data} />
        </TabsContent>
        <TabsContent value="reports">
          <ReportsQueue reports={state.reports} memberById={memberById} dispatch={dispatch} />
        </TabsContent>
        <TabsContent value="members">
          <Members members={state.members} you={state.you} dispatch={dispatch} />
        </TabsContent>
        <TabsContent value="audit">
          <AuditLog audit={state.audit} memberById={memberById} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Person({ member }: { member?: DemoMember }) {
  const name = member?.name || "Unknown member";
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-primary">
        {name[0]}
      </span>
      <span className="truncate font-semibold">{name}</span>
      {member && <span className="hidden truncate text-xs text-muted-foreground sm:inline">@{member.handle}</span>}
    </span>
  );
}

function Overview({
  data, openReports, suspended, onOpenReports,
}: { data: DemoDataset; openReports: number; suspended: number; onOpenReports: () => void }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="Members" value={data.totals.members} />
        <StatCard label="Posts" value={data.totals.posts} />
        <StatCard label="Reviews" value={data.totals.reviews} />
        <StatCard label="Open reports" value={openReports} tone="warning" hint="Waiting for a moderator" />
        <StatCard label="Reports (all time)" value={data.reportsByReason.reduce((sum, row) => sum + row.count, 0)} />
        <StatCard label="Suspended members" value={suspended} />
      </div>
      {openReports > 0 && (
        <button onClick={onOpenReports} className="w-full rounded-3xl bg-primary p-5 text-left text-primary-foreground shadow-lg transition hover:opacity-90">
          <p className="text-lg font-bold">{openReports} report{openReports === 1 ? "" : "s"} need review</p>
          <p className="text-sm opacity-80">Open the reports queue →</p>
        </button>
      )}
      <div className="space-y-2 rounded-3xl border bg-card p-6 text-sm text-muted-foreground">
        <p className="font-semibold text-foreground">How moderation works</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Members report posts, comments, replies, reviews or profiles.</li>
          <li>Moderators remove the content, suspend the member, resolve with no action, or dismiss.</li>
          <li>Every action is written to an append-only audit log at the same moment.</li>
          <li>In the live system, Firestore security rules enforce all of this on the server.</li>
        </ol>
      </div>
    </div>
  );
}

function Analytics({ data }: { data: DemoDataset }) {
  const [range, setRange] = useState<7 | 30 | 90>(30);
  const label = (date: string) =>
    new Date(date + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const slice = (rows: { date: string; count: number }[]) =>
    rows.slice(-range).map((row) => ({ day: label(row.date), count: row.count }));
  const signups = slice(data.signupsPerDay);
  const posts = slice(data.postsPerDay);
  const sum = (rows: { count: number }[]) => rows.reduce((total, row) => total + row.count, 0);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Activity over the last {range} days</p>
        <Tabs value={String(range)} onValueChange={(value) => setRange(Number(value) as 7 | 30 | 90)}>
          <TabsList>
            <TabsTrigger value="7">7 days</TabsTrigger>
            <TabsTrigger value="30">30 days</TabsTrigger>
            <TabsTrigger value="90">90 days</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <StatCard label={`New members (${range}d)`} value={sum(signups)} />
        <StatCard label={`New posts (${range}d)`} value={sum(posts)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-3xl border bg-card p-5">
          <h3 className="font-semibold">New members per day</h3>
          <DailyBars data={signups} label="New members" />
        </section>
        <section className="space-y-3 rounded-3xl border bg-card p-5">
          <h3 className="font-semibold">New posts per day</h3>
          <DailyBars data={posts} label="New posts" />
        </section>
        <section className="space-y-3 rounded-3xl border bg-card p-5">
          <h3 className="font-semibold">Reviews by category</h3>
          <CategoryBars data={data.reviewsByCategory} dataKey="category" label="Reviews" />
        </section>
        <section className="space-y-3 rounded-3xl border bg-card p-5">
          <h3 className="font-semibold">Reports by reason (all time)</h3>
          <CategoryBars
            data={data.reportsByReason.map((row) => ({ reason: REPORT_REASONS[row.reason], count: row.count }))}
            dataKey="reason"
            label="Reports"
          />
        </section>
      </div>
      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h3 className="font-semibold">Most discussed titles</h3>
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">Title</th>
              <th className="py-1 font-medium">Category</th>
              <th className="py-1 text-right font-medium">Posts</th>
              <th className="py-1 text-right font-medium">Reviews</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.topTitles.map((title) => (
              <tr key={title.title}>
                <td className="py-2">{title.title}</td>
                <td className="py-2 text-muted-foreground">{title.category}</td>
                <td className="py-2 text-right tabular-nums">{title.posts}</td>
                <td className="py-2 text-right tabular-nums">{title.reviews}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function ReportsQueue({
  reports, memberById, dispatch,
}: {
  reports: DemoReport[];
  memberById: Map<string, DemoMember>;
  dispatch: (action: DemoAction, message?: string) => void;
}) {
  const [status, setStatus] = useState<ReportStatus>("open");
  const visible = reports
    .filter((report) => report.status === status)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={status} onValueChange={(value) => setStatus(value as ReportStatus)}>
          <TabsList>
            <TabsTrigger value="open">Open</TabsTrigger>
            <TabsTrigger value="resolved">Resolved</TabsTrigger>
            <TabsTrigger value="dismissed">Dismissed</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button
          variant="outline"
          onClick={() => {
            setStatus("open");
            dispatch({ type: "simulate-report" }, "A member just reported something");
          }}
        >
          <Flag className="size-4" /> Simulate a member report
        </Button>
      </div>
      {!visible.length ? (
        <EmptyState>{status === "open" ? "No open reports. The community is behaving." : `No ${status} reports.`}</EmptyState>
      ) : (
        <div className="space-y-4">
          {visible.map((report) => (
            <ReportCard key={report.id} report={report} memberById={memberById} dispatch={dispatch} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReportCard({
  report, memberById, dispatch,
}: {
  report: DemoReport;
  memberById: Map<string, DemoMember>;
  dispatch: (action: DemoAction, message?: string) => void;
}) {
  const [note, setNote] = useState("");
  const owner = memberById.get(report.targetOwnerId);
  const isUser = report.targetType === "user";
  return (
    <article className="space-y-4 rounded-3xl border bg-card p-5">
      <header className="flex flex-wrap items-center gap-2">
        <StatusBadge status={report.status} />
        <Badge variant="outline">{TARGET_LABELS[report.targetType]}</Badge>
        <Badge variant="secondary">{REPORT_REASONS[report.reason]}</Badge>
        <span className="ml-auto text-xs text-muted-foreground">Reported {ago(report.createdAt)}</span>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reported member</p>
          <div className="flex items-center gap-2">
            <Person member={owner} />
            {owner?.suspended && <Badge variant="destructive">Suspended</Badge>}
          </div>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reported by</p>
          <Person member={memberById.get(report.reporterId)} />
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {isUser ? "Profile" : "Content"}{" "}
          {report.contentRemoved ? (
            <span className="normal-case">· removed</span>
          ) : (
            <span className="normal-case text-emerald-700">· still live</span>
          )}
        </p>
        <p className={"whitespace-pre-wrap break-words rounded-2xl bg-secondary p-4 text-sm " + (report.contentRemoved ? "line-through opacity-60" : "")}>
          {report.preview}
        </p>
      </div>
      {report.details && (
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reporter&apos;s note</p>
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
            {!isUser && (
              <Button variant="destructive" onClick={() => dispatch({ type: "remove-content", reportId: report.id, note }, "Content removed and report resolved")}>
                <Trash2 className="size-4" /> Remove content
              </Button>
            )}
            {!owner?.suspended && !owner?.role && (
              <Button
                variant="outline"
                className="border-destructive text-destructive hover:bg-destructive/10"
                onClick={() => dispatch({ type: "suspend-from-report", reportId: report.id, note: note || REPORT_REASONS[report.reason] }, "Member suspended and report resolved")}
              >
                <ShieldOff className="size-4" /> Suspend member
              </Button>
            )}
            <Button variant="secondary" onClick={() => dispatch({ type: "resolve", reportId: report.id, note }, "Report marked resolved")}>
              Mark resolved
            </Button>
            <Button variant="ghost" onClick={() => dispatch({ type: "dismiss", reportId: report.id, note }, "Report dismissed")}>
              Dismiss
            </Button>
          </div>
        </div>
      ) : (
        <footer className="flex flex-wrap items-center gap-3 border-t pt-4 text-sm">
          <span className="text-muted-foreground">
            {report.status === "resolved" ? "Resolved" : "Dismissed"} {ago(report.resolvedAt)}
            {report.action && report.action !== "none" && (
              <> · {report.action === "content_removed" ? "content removed" : "member suspended"}</>
            )}
          </span>
          {report.resolvedBy && (
            <span className="flex items-center gap-2">by <Person member={memberById.get(report.resolvedBy)} /></span>
          )}
          {report.note && <span className="w-full italic text-muted-foreground">“{report.note}”</span>}
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => dispatch({ type: "reopen", reportId: report.id }, "Report reopened")}>
            Reopen
          </Button>
        </footer>
      )}
    </article>
  );
}

function Members({
  members, you, dispatch,
}: {
  members: DemoMember[];
  you: string;
  dispatch: (action: DemoAction, message?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "staff" | "suspended">("all");
  const [suspending, setSuspending] = useState<DemoMember | null>(null);
  const [reason, setReason] = useState("");
  const term = search.trim().toLowerCase();
  const visible = members
    .filter((member) => !term || member.name.toLowerCase().includes(term) || member.handle.includes(term))
    .filter((member) => (filter === "staff" ? !!member.role : filter === "suspended" ? !!member.suspended : true))
    .sort((a, b) => Date.parse(b.joinedAt) - Date.parse(a.joinedAt));
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search members" className="pl-9" placeholder="Search by name or username" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <Tabs value={filter} onValueChange={(value) => setFilter(value as typeof filter)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="staff">Staff</TabsTrigger>
            <TabsTrigger value="suspended">Suspended</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {!visible.length ? (
        <EmptyState>No members match.</EmptyState>
      ) : (
        <ul className="divide-y rounded-3xl border bg-card">
          {visible.map((member) => {
            const isYou = member.id === you;
            return (
              <li key={member.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Person member={member} />
                    {member.role && <RoleBadge role={member.role} />}
                    {member.suspended && <Badge variant="destructive">Suspended</Badge>}
                    {isYou && <Badge variant="outline">You</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Joined {ago(member.joinedAt)}
                    {member.suspended && ` · Suspended: ${member.suspended.reason}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!member.role && !isYou &&
                    (member.suspended ? (
                      <Button size="sm" variant="outline" onClick={() => dispatch({ type: "unsuspend", memberId: member.id }, "Suspension lifted")}>
                        <UserCheck className="size-4" /> Lift suspension
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="border-destructive text-destructive hover:bg-destructive/10" onClick={() => { setReason(""); setSuspending(member); }}>
                        <ShieldOff className="size-4" /> Suspend
                      </Button>
                    ))}
                  {!isYou && member.role === "admin" && (
                    <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "revoke-admin", memberId: member.id }, "Admin role removed")}>
                      <ShieldCheck className="size-4" /> Remove admin
                    </Button>
                  )}
                  {!isYou && !member.role && !member.suspended && (
                    <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "grant-admin", memberId: member.id }, `${member.name} is now an admin`)}>
                      <ShieldPlus className="size-4" /> Make admin
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={!!suspending} onOpenChange={(open) => !open && setSuspending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspend {suspending?.name}?</DialogTitle>
            <DialogDescription>
              They can still browse, but cannot post, comment or write reviews until the suspension is lifted.
            </DialogDescription>
          </DialogHeader>
          <Textarea aria-label="Suspension reason" maxLength={500} placeholder="Reason (shown to the member)" value={reason} onChange={(event) => setReason(event.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSuspending(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={!reason.trim()}
              onClick={() => {
                if (suspending) dispatch({ type: "suspend", memberId: suspending.id, reason }, "Member suspended");
                setSuspending(null);
              }}
            >
              Suspend
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AuditLog({
  audit, memberById,
}: {
  audit: { id: string; actorId: string; action: string; targetUserId?: string; note?: string; createdAt: string }[];
  memberById: Map<string, DemoMember>;
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Append-only record of every moderation action. In the live system, entries cannot be edited or deleted, even by superadmins.
      </p>
      <ol className="divide-y rounded-3xl border bg-card">
        {audit.map((entry) => {
          const label = AUDIT_LABELS[entry.action] ?? { text: entry.action, tone: "" };
          const target = entry.targetUserId ? memberById.get(entry.targetUserId) : undefined;
          return (
            <li key={entry.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <Person member={memberById.get(entry.actorId)} />
                <Badge variant="outline" className={"border-transparent " + label.tone}>{label.text}</Badge>
                {target && <span className="text-sm text-muted-foreground">→ {target.name}</span>}
                {entry.note && <span className="w-full text-sm italic text-muted-foreground">“{entry.note}”</span>}
              </div>
              <time className="text-xs text-muted-foreground">{ago(entry.createdAt)}</time>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
