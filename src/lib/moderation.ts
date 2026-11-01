import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Firestore,
  type Timestamp,
} from "firebase/firestore";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type StaffRole = "admin" | "superadmin";
export type ReportTargetType = "post" | "comment" | "reply" | "review" | "user";
export type ReportStatus = "open" | "resolved" | "dismissed";
export type ReportAction = "none" | "content_removed" | "user_suspended";
export type AuditAction =
  | "report_resolved"
  | "report_dismissed"
  | "report_reopened"
  | "content_removed"
  | "user_suspended"
  | "user_unsuspended"
  | "admin_granted"
  | "admin_revoked";

export const REPORT_REASONS = {
  spam: "Spam or advertising",
  harassment: "Harassment or bullying",
  hate: "Hate speech",
  sexual: "Sexual or explicit content",
  violence: "Violence or threats",
  misinformation: "False information",
  impersonation: "Impersonation",
  other: "Something else",
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

export const TARGET_LABELS: Record<ReportTargetType, string> = {
  post: "Post",
  comment: "Comment",
  reply: "Reply",
  review: "Review",
  user: "User",
};

export interface ReportTarget {
  type: ReportTargetType;
  /** Firestore document path, e.g. "posts/abc" or "posts/abc/comments/xyz". */
  path: string;
  /** UID of the member who owns the reported content (or the reported user). */
  ownerId: string;
  /** Short text snapshot shown to moderators. */
  preview?: string;
}

export interface Report {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetPath: string;
  targetOwnerId: string;
  reason: ReportReason;
  details?: string;
  preview?: string;
  status: ReportStatus;
  action?: ReportAction;
  resolutionNote?: string;
  resolvedBy?: string;
  createdAt?: Timestamp;
  resolvedAt?: Timestamp;
}

export interface AuditEntry {
  id: string;
  actorId: string;
  action: AuditAction;
  targetPath?: string;
  targetUserId?: string;
  reportId?: string;
  note?: string;
  createdAt?: Timestamp;
}

// ---------------------------------------------------------------------------
// Target helpers
// ---------------------------------------------------------------------------

export const targetPaths = {
  post: (postId: string) => `posts/${postId}`,
  comment: (postId: string, commentId: string) =>
    `posts/${postId}/comments/${commentId}`,
  reply: (postId: string, commentId: string, replyId: string) =>
    `posts/${postId}/comments/${commentId}/replies/${replyId}`,
  review: (reviewId: string) => `reviews/${reviewId}`,
  user: (uid: string) => `users/${uid}`,
};

/** One report per member per target: the ID is deterministic, so a second
 * report becomes an update, which the security rules reject. */
export function reportIdFor(reporterId: string, target: ReportTarget) {
  return `${reporterId}__${target.type}__${target.path.replace(/\//g, "~")}`;
}

/** Where a moderator can see the reported item in the app. */
export function targetHref(type: ReportTargetType, path: string) {
  const parts = path.split("/");
  if (type === "user") return `/profile/${parts[1]}`;
  if (type === "review") return null;
  return `/posts/${parts[1]}`;
}

export function previewOf(text?: string | null) {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  return clean.length > 280 ? clean.slice(0, 277) + "…" : clean;
}

// ---------------------------------------------------------------------------
// Member actions
// ---------------------------------------------------------------------------

export class AlreadyReportedError extends Error {
  constructor() {
    super("You have already reported this.");
  }
}

export async function submitReport(
  db: Firestore,
  reporterId: string,
  target: ReportTarget,
  reason: ReportReason,
  details: string,
) {
  const ref = doc(db, "reports", reportIdFor(reporterId, target));
  // Reporters may read their own report, so a duplicate can be detected
  // up front and explained instead of surfacing a permission error.
  const existing = await getDoc(ref).catch(() => null);
  if (existing?.exists()) throw new AlreadyReportedError();
  await setDoc(ref, {
    reporterId,
    targetType: target.type,
    targetPath: target.path,
    targetOwnerId: target.ownerId,
    reason,
    details: details.trim().slice(0, 500),
    preview: previewOf(target.preview),
    status: "open",
    createdAt: serverTimestamp(),
  });
}

// ---------------------------------------------------------------------------
// Staff actions — every change is paired with an audit-log entry in the same
// atomic batch, so there is never an action without a record of who did it.
// ---------------------------------------------------------------------------

function audit(
  db: Firestore,
  actorId: string,
  action: AuditAction,
  extra: Omit<AuditEntry, "id" | "actorId" | "action" | "createdAt">,
) {
  const ref = doc(collection(db, "adminLogs"));
  const entry: Record<string, unknown> = {
    actorId,
    action,
    createdAt: serverTimestamp(),
  };
  for (const [key, value] of Object.entries(extra))
    if (value !== undefined && value !== "") entry[key] = value;
  return { ref, entry };
}

function resolution(
  actorId: string,
  status: ReportStatus,
  action: ReportAction,
  note: string,
) {
  return {
    status,
    action,
    resolutionNote: note.trim().slice(0, 500),
    resolvedBy: actorId,
    resolvedAt: serverTimestamp(),
  };
}

export async function dismissReport(
  db: Firestore,
  actorId: string,
  report: Report,
  note = "",
) {
  const batch = writeBatch(db);
  batch.update(
    doc(db, "reports", report.id),
    resolution(actorId, "dismissed", "none", note),
  );
  const log = audit(db, actorId, "report_dismissed", {
    reportId: report.id,
    targetPath: report.targetPath,
    targetUserId: report.targetOwnerId,
    note,
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

export async function reopenReport(
  db: Firestore,
  actorId: string,
  report: Report,
) {
  const batch = writeBatch(db);
  batch.update(
    doc(db, "reports", report.id),
    resolution(actorId, "open", "none", ""),
  );
  const log = audit(db, actorId, "report_reopened", {
    reportId: report.id,
    targetPath: report.targetPath,
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

export async function resolveReport(
  db: Firestore,
  actorId: string,
  report: Report,
  note = "",
) {
  const batch = writeBatch(db);
  batch.update(
    doc(db, "reports", report.id),
    resolution(actorId, "resolved", "none", note),
  );
  const log = audit(db, actorId, "report_resolved", {
    reportId: report.id,
    targetPath: report.targetPath,
    targetUserId: report.targetOwnerId,
    note,
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

/** Delete reported content and close the report in one atomic write. */
export async function removeContent(
  db: Firestore,
  actorId: string,
  target: { path: string; ownerId: string },
  report?: Report,
  note = "",
) {
  const batch = writeBatch(db);
  batch.delete(doc(db, target.path));
  if (report)
    batch.update(
      doc(db, "reports", report.id),
      resolution(actorId, "resolved", "content_removed", note),
    );
  const log = audit(db, actorId, "content_removed", {
    reportId: report?.id,
    targetPath: target.path,
    targetUserId: target.ownerId,
    note,
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

export async function suspendUser(
  db: Firestore,
  actorId: string,
  uid: string,
  reason: string,
  report?: Report,
) {
  const batch = writeBatch(db);
  batch.set(doc(db, "suspensions", uid), {
    reason: reason.trim().slice(0, 500) || "Community guidelines violation",
    suspendedBy: actorId,
    createdAt: serverTimestamp(),
  });
  if (report)
    batch.update(
      doc(db, "reports", report.id),
      resolution(actorId, "resolved", "user_suspended", reason),
    );
  const log = audit(db, actorId, "user_suspended", {
    reportId: report?.id,
    targetUserId: uid,
    targetPath: targetPaths.user(uid),
    note: reason,
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

export async function unsuspendUser(
  db: Firestore,
  actorId: string,
  uid: string,
) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "suspensions", uid));
  const log = audit(db, actorId, "user_unsuspended", {
    targetUserId: uid,
    targetPath: targetPaths.user(uid),
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

/** Superadmin only (enforced by security rules). */
export async function grantAdmin(db: Firestore, actorId: string, uid: string) {
  const batch = writeBatch(db);
  batch.set(doc(db, "roles", uid), {
    role: "admin",
    grantedBy: actorId,
    grantedAt: serverTimestamp(),
  });
  const log = audit(db, actorId, "admin_granted", {
    targetUserId: uid,
    targetPath: targetPaths.user(uid),
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

/** Superadmin only (enforced by security rules). */
export async function revokeAdmin(db: Firestore, actorId: string, uid: string) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "roles", uid));
  const log = audit(db, actorId, "admin_revoked", {
    targetUserId: uid,
    targetPath: targetPaths.user(uid),
  });
  batch.set(log.ref, log.entry);
  await batch.commit();
}

/** Staff remove content directly from the feed (no report attached). */
export function removeContentDirectly(
  db: Firestore,
  actorId: string,
  path: string,
  ownerId: string,
) {
  return removeContent(db, actorId, { path, ownerId }, undefined, "Removed from feed");
}

