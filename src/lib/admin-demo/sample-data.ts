/**
 * Sample data for the demonstration admin panel.
 *
 * Generated on the server from a fixed seed, so every demo shows the same
 * believable community. Dates are relative to "now", so charts always end
 * today. Nothing here touches the real database.
 */
import type { ReportReason, ReportStatus, ReportTargetType } from "../moderation";

export type DemoRole = "admin" | "superadmin";
export interface DemoMember {
  id: string;
  name: string;
  handle: string;
  joinedAt: string; // ISO
  role?: DemoRole;
  suspended?: { reason: string; at: string };
}
export interface DemoReport {
  id: string;
  reporterId: string;
  targetOwnerId: string;
  targetType: ReportTargetType;
  reason: ReportReason;
  details: string;
  preview: string;
  status: ReportStatus;
  createdAt: string;
  resolvedBy?: string;
  resolvedAt?: string;
  action?: "none" | "content_removed" | "user_suspended";
  note?: string;
  contentRemoved?: boolean;
}
export interface DemoAuditEntry {
  id: string;
  actorId: string;
  action: string;
  targetUserId?: string;
  note?: string;
  createdAt: string;
}
export interface DemoDataset {
  generatedAt: string;
  you: string; // the superadmin account used in the demo
  members: DemoMember[];
  reports: DemoReport[];
  audit: DemoAuditEntry[];
  signupsPerDay: { date: string; count: number }[]; // 90 days, oldest first
  postsPerDay: { date: string; count: number }[];
  reviewsByCategory: { category: string; count: number }[];
  reportsByReason: { reason: ReportReason; count: number }[];
  totals: { members: number; posts: number; reviews: number };
  topTitles: { title: string; category: string; posts: number; reviews: number }[];
}

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

/** Small deterministic random generator (mulberry32). */
function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PEOPLE: [string, string][] = [
  ["Ibrahim (you)", "ibrahim"], ["Sara Alharbi", "sara.reads"], ["Omar Khalid", "omar_plays"],
  ["Lina Haddad", "lina.h"], ["Yousef Nasser", "yousef.films"], ["Maya Rahman", "maya_anime"],
  ["Khalid Aldossary", "kd.games"], ["Noura Alqahtani", "noura.watches"], ["Fahad Alotaibi", "fahad_ftw"],
  ["Reem Saleh", "reem.s"], ["Hassan Ali", "hassan.cinema"], ["Dana Omar", "dana_listens"],
  ["Faisal Almutairi", "faisal.rpg"], ["Huda Ahmed", "huda.h"], ["Ziad Mansour", "ziad.m"],
  ["Rania Fares", "rania_tv"], ["Tariq Hamdan", "tariq.t"], ["Aisha Malik", "aisha.reviews"],
  ["Bilal Youssef", "bilal_b"], ["Jana Khoury", "jana.k"], ["Majed Alshehri", "majed.s"],
  ["Salma Idris", "salma_i"], ["Nawaf Alenezi", "nawaf.n"], ["Leen Barakat", "leen.b"],
  ["CheapFollowers4U", "followers_4u"], ["Official Netflix Support", "netflix.support.help"],
];

export function buildDemoDataset(now = Date.now()): DemoDataset {
  const random = seeded(499);
  const iso = (time: number) => new Date(time).toISOString();
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const start = today.getTime() - 89 * DAY;

  const members: DemoMember[] = PEOPLE.map(([name, handle], index) => ({
    id: "m" + index,
    name,
    handle,
    joinedAt: iso(now - (index === 0 ? 120 : Math.floor(random() * 88) + 1) * DAY - Math.floor(random() * 20) * HOUR),
  }));
  members[0].role = "superadmin";
  members[2].role = "admin";
  members[24].suspended = { reason: "Repeated spam advertising", at: iso(now - 3 * DAY) };

  // Gentle growth with weekend peaks; the last two weeks are busier (a launch).
  const series = (base: number, spread: number) =>
    Array.from({ length: 90 }, (_, i) => {
      const date = new Date(start + i * DAY);
      const weekend = [5, 6].includes(date.getUTCDay()) ? 1.4 : 1;
      const growth = 1 + i / 90 + (i > 75 ? 0.6 : 0);
      return {
        date: iso(start + i * DAY).slice(0, 10),
        count: Math.max(0, Math.round((base + random() * spread) * weekend * growth)),
      };
    });
  const signupsPerDay = series(2, 4);
  const postsPerDay = series(9, 12);

  const report = (
    id: string,
    reporter: number,
    owner: number,
    targetType: ReportTargetType,
    reason: ReportReason,
    preview: string,
    details: string,
    hoursAgo: number,
    status: ReportStatus = "open",
    extra: Partial<DemoReport> = {},
  ): DemoReport => ({
    id,
    reporterId: "m" + reporter,
    targetOwnerId: "m" + owner,
    targetType,
    reason,
    preview,
    details,
    status,
    createdAt: iso(now - hoursAgo * HOUR),
    ...extra,
  });

  const reports: DemoReport[] = [
    report("r1", 1, 24, "post", "spam", "Get 10K followers for just $5!! DM me now, limited offer", "Same message posted under five different movies today.", 1),
    report("r2", 7, 25, "user", "impersonation", "Official Netflix Support: DM us your account email to fix billing", "This is not Netflix. They are asking people for their login.", 3),
    report("r3", 3, 16, "comment", "harassment", "Nobody cares about your opinion, just delete your account", "Keeps replying to me like this on every review I write.", 6),
    report("r4", 11, 14, "review", "misinformation", "This film was banned in 12 countries and the director was arrested", "None of this is true, it misleads people reading the reviews.", 20),
    report("r5", 9, 22, "reply", "spam", "Free game codes here: totally-legit-codes.example", "Suspicious link, looks like phishing.", 28),
    report("r6", 5, 18, "post", "other", "Full ending of the new season, no spoiler tag", "Please ask people to mark spoilers.", 40),
    report("r7", 12, 24, "post", "spam", "Cheap followers, real accounts, fast delivery", "Same account as before.", 74, "resolved",
      { resolvedBy: "m2", resolvedAt: iso(now - 72 * HOUR), action: "user_suspended", note: "Third spam report, suspended", contentRemoved: true }),
    report("r8", 4, 10, "review", "harassment", "Only idiots would rate this above a 5", "Insulting other reviewers.", 96, "resolved",
      { resolvedBy: "m0", resolvedAt: iso(now - 90 * HOUR), action: "content_removed", note: "Insults other members", contentRemoved: true }),
    report("r9", 20, 6, "post", "misinformation", "Elden Ring is getting a sequel next month", "Rumor posted as fact.", 130, "dismissed",
      { resolvedBy: "m2", resolvedAt: iso(now - 120 * HOUR), action: "none", note: "Clearly marked as a rumor in the post" }),
    report("r10", 15, 3, "comment", "other", "I disagree, the book was much better than the film", "I don't like this opinion.", 160, "dismissed",
      { resolvedBy: "m0", resolvedAt: iso(now - 150 * HOUR), action: "none", note: "Disagreement is allowed" }),
  ];

  const audit: DemoAuditEntry[] = [
    { id: "a1", actorId: "m2", action: "user_suspended", targetUserId: "m24", note: "Third spam report, suspended", createdAt: iso(now - 72 * HOUR) },
    { id: "a2", actorId: "m0", action: "content_removed", targetUserId: "m10", note: "Insults other members", createdAt: iso(now - 90 * HOUR) },
    { id: "a3", actorId: "m2", action: "report_dismissed", targetUserId: "m6", note: "Clearly marked as a rumor in the post", createdAt: iso(now - 120 * HOUR) },
    { id: "a4", actorId: "m0", action: "report_dismissed", targetUserId: "m3", note: "Disagreement is allowed", createdAt: iso(now - 150 * HOUR) },
    { id: "a5", actorId: "m0", action: "admin_granted", targetUserId: "m2", createdAt: iso(now - 200 * HOUR) },
  ];

  return {
    generatedAt: iso(now),
    you: "m0",
    members,
    reports,
    audit,
    signupsPerDay,
    postsPerDay,
    reviewsByCategory: [
      { category: "Movies", count: 412 },
      { category: "Anime", count: 268 },
      { category: "TV Shows", count: 231 },
      { category: "Games", count: 187 },
      { category: "Music", count: 64 },
    ],
    reportsByReason: [
      { reason: "spam", count: 23 },
      { reason: "harassment", count: 11 },
      { reason: "misinformation", count: 7 },
      { reason: "impersonation", count: 4 },
      { reason: "other", count: 9 },
    ],
    totals: { members: 1284, posts: 6930, reviews: 1162 },
    topTitles: [
      { title: "Dune: Part Two", category: "Movies", posts: 86, reviews: 41 },
      { title: "Attack on Titan", category: "Anime", posts: 74, reviews: 38 },
      { title: "Elden Ring", category: "Games", posts: 61, reviews: 29 },
      { title: "Breaking Bad", category: "TV Shows", posts: 52, reviews: 33 },
      { title: "Spirited Away", category: "Anime", posts: 47, reviews: 30 },
      { title: "Oppenheimer", category: "Movies", posts: 44, reviews: 27 },
      { title: "The Last of Us", category: "TV Shows", posts: 39, reviews: 22 },
      { title: "Stardew Valley", category: "Games", posts: 31, reviews: 18 },
    ],
  };
}
