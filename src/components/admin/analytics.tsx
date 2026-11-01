"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  collection,
  limit,
  orderBy,
  query,
  type Timestamp,
} from "firebase/firestore";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { useCollection, useFirestore, useMemoFirebase } from "@/firebase";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { mediaLabels, type MediaType } from "@/lib/media-model";
import { REPORT_REASONS, type ReportReason, type ReportStatus } from "@/lib/moderation";
import { StatCard } from "./shared";

// One validated series color (dataviz palette slot 1), stepped for dark mode.
const seriesConfig = (label: string): ChartConfig => ({
  count: { label, theme: { light: "#2a78d6", dark: "#3987e5" } },
});

type Range = 7 | 30 | 90;
type Dated = { createdAt?: Timestamp; updatedAt?: Timestamp };
type Post = Dated & {
  visibility?: string;
  taggedMedia?: { id: string; type: MediaType; title: string }[];
};
type Review = Dated & { mediaType?: MediaType; mediaKey?: string; mediaId?: string; title?: string };
type ReportRow = { reason: ReportReason; status: ReportStatus; createdAt?: Timestamp };

const DAY = 24 * 60 * 60 * 1000;

/** Count items per calendar day for the last `days` days (oldest first). */
function perDay(items: Dated[], days: number, field: "createdAt" | "updatedAt" = "createdAt") {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = today.getTime() - (days - 1) * DAY;
  const buckets = Array.from({ length: days }, (_, index) => ({
    day: new Date(start + index * DAY).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    }),
    count: 0,
  }));
  for (const item of items) {
    const time = item[field]?.toMillis?.();
    if (!time || time < start) continue;
    const index = Math.floor((time - start) / DAY);
    if (index >= 0 && index < days) buckets[index].count += 1;
  }
  return buckets;
}

export function AdminAnalytics() {
  const db = useFirestore();
  const [range, setRange] = useState<Range>(30);

  // Bounded reads: enough for a demo-scale community, never an unbounded scan.
  const users = useCollection<Dated>(
    useMemoFirebase(() => query(collection(db, "users"), limit(1000)), [db]),
  );
  const posts = useCollection<Post>(
    useMemoFirebase(
      () => query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(1000)),
      [db],
    ),
  );
  const reviews = useCollection<Review>(
    useMemoFirebase(() => query(collection(db, "reviews"), limit(1000)), [db]),
  );
  const reports = useCollection<ReportRow>(
    useMemoFirebase(() => query(collection(db, "reports"), limit(1000)), [db]),
  );

  const signups = useMemo(() => perDay(users.data || [], range), [users.data, range]);
  const postsPerDay = useMemo(() => perDay(posts.data || [], range), [posts.data, range]);
  const sum = (rows: { count: number }[]) => rows.reduce((total, row) => total + row.count, 0);

  const reportReasons = useMemo(() => {
    const counts = new Map<ReportReason, number>();
    for (const report of reports.data || [])
      counts.set(report.reason, (counts.get(report.reason) || 0) + 1);
    return (Object.keys(REPORT_REASONS) as ReportReason[])
      .map((reason) => ({ reason: REPORT_REASONS[reason], count: counts.get(reason) || 0 }))
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [reports.data]);

  const reportStatus = useMemo(() => {
    const counts = { open: 0, resolved: 0, dismissed: 0 };
    for (const report of reports.data || []) counts[report.status] += 1;
    return counts;
  }, [reports.data]);

  const reviewsByCategory = useMemo(() => {
    const counts = new Map<MediaType, number>();
    for (const review of reviews.data || [])
      if (review.mediaType) counts.set(review.mediaType, (counts.get(review.mediaType) || 0) + 1);
    return [...counts.entries()]
      .map(([type, count]) => ({ category: mediaLabels[type] || type, count }))
      .sort((a, b) => b.count - a.count);
  }, [reviews.data]);

  // "Most discussed" = tagged in posts + reviewed, combined per title.
  const topTitles = useMemo(() => {
    const titles = new Map<string, { title: string; type: MediaType; id: string; posts: number; reviews: number }>();
    for (const post of posts.data || [])
      for (const media of post.taggedMedia || []) {
        const key = media.type + "_" + media.id;
        const entry = titles.get(key) || { title: media.title, type: media.type, id: media.id, posts: 0, reviews: 0 };
        entry.posts += 1;
        titles.set(key, entry);
      }
    for (const review of reviews.data || []) {
      if (!review.mediaKey || !review.mediaType || !review.title) continue;
      const id = review.mediaId || review.mediaKey.slice(review.mediaType.length + 1);
      const entry = titles.get(review.mediaKey) ||
        { title: review.title, type: review.mediaType, id, posts: 0, reviews: 0 };
      entry.reviews += 1;
      titles.set(review.mediaKey, entry);
    }
    return [...titles.values()]
      .sort((a, b) => b.posts + b.reviews - (a.posts + a.reviews))
      .slice(0, 8);
  }, [posts.data, reviews.data]);

  const loading = users.isLoading || posts.isLoading || reviews.isLoading || reports.isLoading;
  const failed = users.error || posts.error || reviews.error || reports.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Activity over the last {range} days{loading ? " · loading…" : ""}
        </p>
        <Tabs value={String(range)} onValueChange={(value) => setRange(Number(value) as Range)}>
          <TabsList>
            <TabsTrigger value="7">7 days</TabsTrigger>
            <TabsTrigger value="30">30 days</TabsTrigger>
            <TabsTrigger value="90">90 days</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          Some analytics could not be loaded. Check that the latest Firestore rules are deployed.
        </p>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={`New members (${range}d)`} value={users.isLoading ? null : sum(signups)} />
        <StatCard label={`New posts (${range}d)`} value={posts.isLoading ? null : sum(postsPerDay)} />
        <StatCard label="Open reports" value={reports.isLoading ? null : reportStatus.open} tone="warning" />
        <StatCard
          label="Reports handled"
          value={reports.isLoading ? null : reportStatus.resolved + reportStatus.dismissed}
          hint={reports.isLoading ? undefined : `${reportStatus.resolved} resolved · ${reportStatus.dismissed} dismissed`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="New members per day">
          <DailyBars data={signups} label="New members" />
        </ChartCard>
        <ChartCard title="New posts per day">
          <DailyBars data={postsPerDay} label="New posts" />
        </ChartCard>
        <ChartCard title="Reviews by category" empty={!reviewsByCategory.length} emptyText="No reviews yet.">
          <CategoryBars data={reviewsByCategory} dataKey="category" label="Reviews" />
        </ChartCard>
        <ChartCard title="Reports by reason (all time)" empty={!reportReasons.length} emptyText="No reports yet.">
          <CategoryBars data={reportReasons} dataKey="reason" label="Reports" />
        </ChartCard>
      </div>

      <section className="rounded-3xl border bg-card p-5 space-y-3">
        <h3 className="font-semibold">Most discussed titles</h3>
        {!topTitles.length ? (
          <p className="text-sm text-muted-foreground">No titles tagged or reviewed yet.</p>
        ) : (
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
              {topTitles.map((title) => (
                <tr key={title.type + title.id}>
                  <td className="py-2">
                    <Link className="hover:text-primary hover:underline" href={`/media/${title.type}/${encodeURIComponent(title.id)}`}>
                      {title.title}
                    </Link>
                  </td>
                  <td className="py-2 text-muted-foreground">{mediaLabels[title.type] || title.type}</td>
                  <td className="py-2 text-right tabular-nums">{title.posts}</td>
                  <td className="py-2 text-right tabular-nums">{title.reviews}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        Based on the most recent 1,000 records of each type. Counts are computed in the browser from data your admin role is allowed to read.
      </p>
    </div>
  );
}

function ChartCard({
  title,
  children,
  empty,
  emptyText,
}: {
  title: string;
  children: React.ReactNode;
  empty?: boolean;
  emptyText?: string;
}) {
  return (
    <section className="rounded-3xl border bg-card p-5 space-y-3">
      <h3 className="font-semibold">{title}</h3>
      {empty ? (
        <p className="grid h-48 place-items-center text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        children
      )}
    </section>
  );
}

export function DailyBars({ data, label }: { data: { day: string; count: number }[]; label: string }) {
  return (
    <ChartContainer config={seriesConfig(label)} className="h-48 w-full">
      <BarChart data={data} margin={{ left: -6, right: 4, top: 4 }}>
        <CartesianGrid vertical={false} strokeOpacity={0.4} />
        <XAxis dataKey="day" tickLine={false} axisLine={false} minTickGap={24} fontSize={11} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} fontSize={11} />
        <ChartTooltip cursor={{ fillOpacity: 0.15 }} content={<ChartTooltipContent className="min-w-40" />} />
        <Bar dataKey="count" fill="var(--color-count)" radius={[4, 4, 0, 0]} maxBarSize={18} />
      </BarChart>
    </ChartContainer>
  );
}

export function CategoryBars({
  data,
  dataKey,
  label,
}: {
  data: Record<string, string | number>[];
  dataKey: string;
  label: string;
}) {
  return (
    <ChartContainer config={seriesConfig(label)} className="h-48 w-full">
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
        <CartesianGrid horizontal={false} strokeOpacity={0.4} />
        <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
        <YAxis type="category" dataKey={dataKey} tickLine={false} axisLine={false} width={130} fontSize={11} />
        <ChartTooltip cursor={{ fillOpacity: 0.15 }} content={<ChartTooltipContent className="min-w-40" />} />
        <Bar dataKey="count" fill="var(--color-count)" radius={[0, 4, 4, 0]} maxBarSize={18} />
      </BarChart>
    </ChartContainer>
  );
}
