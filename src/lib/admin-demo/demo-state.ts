/**
 * Simulated moderation actions for the demo admin panel.
 *
 * Pure functions: each takes the current state and returns a new one, with an
 * audit entry for every action — the same rule the real panel follows, where
 * an action and its audit entry are written in one atomic batch.
 */
import type { DemoAuditEntry, DemoDataset, DemoMember, DemoReport } from "./sample-data";
import type { ReportReason, ReportTargetType } from "../moderation";

export type DemoState = Pick<DemoDataset, "members" | "reports" | "audit"> & {
  you: string;
  counter: number;
};

export type DemoAction =
  | { type: "remove-content"; reportId: string; note: string }
  | { type: "suspend-from-report"; reportId: string; note: string }
  | { type: "resolve"; reportId: string; note: string }
  | { type: "dismiss"; reportId: string; note: string }
  | { type: "reopen"; reportId: string }
  | { type: "suspend"; memberId: string; reason: string }
  | { type: "unsuspend"; memberId: string }
  | { type: "grant-admin"; memberId: string }
  | { type: "revoke-admin"; memberId: string }
  | { type: "simulate-report" }
  | { type: "reset"; data: DemoDataset };

export function initialDemoState(data: DemoDataset): DemoState {
  return { members: data.members, reports: data.reports, audit: data.audit, you: data.you, counter: 0 };
}

const SAMPLE_INCOMING: {
  reporter: string; owner: string; targetType: ReportTargetType; reason: ReportReason; preview: string; details: string;
}[] = [
  { reporter: "m19", owner: "m21", targetType: "comment", reason: "harassment", preview: "You clearly have no taste, stop posting", details: "Rude to me under my anime review." },
  { reporter: "m13", owner: "m24", targetType: "post", reason: "spam", preview: "Last chance!! 50% off followers packages, link in bio", details: "Spam again from the same account." },
  { reporter: "m8", owner: "m25", targetType: "user", reason: "impersonation", preview: "Official Netflix Support — verify your account here", details: "Fake support account messaging people." },
];

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  if (action.type === "reset") return initialDemoState(action.data);
  const now = new Date().toISOString();
  const counter = state.counter + 1;
  const log = (entry: Omit<DemoAuditEntry, "id" | "actorId" | "createdAt">): DemoAuditEntry => ({
    id: "live-" + counter, actorId: state.you, createdAt: now, ...entry,
  });
  const findReport = (id: string) => state.reports.find((report) => report.id === id);
  const findMember = (id: string) => state.members.find((member) => member.id === id);
  const updateReport = (id: string, patch: Partial<DemoReport>) =>
    state.reports.map((report) => (report.id === id ? { ...report, ...patch } : report));
  const updateMember = (id: string, patch: Partial<DemoMember>) =>
    state.members.map((member) => (member.id === id ? { ...member, ...patch } : member));
  const closed = (note: string, act: DemoReport["action"], status: "resolved" | "dismissed" = "resolved") => ({
    status, action: act, note: note.trim() || undefined, resolvedBy: state.you, resolvedAt: now,
  });

  switch (action.type) {
    case "remove-content": {
      const report = findReport(action.reportId);
      if (!report || report.status !== "open" || report.targetType === "user") return state;
      return {
        ...state, counter,
        reports: updateReport(report.id, { ...closed(action.note, "content_removed"), contentRemoved: true }),
        audit: [log({ action: "content_removed", targetUserId: report.targetOwnerId, note: action.note.trim() || undefined }), ...state.audit],
      };
    }
    case "suspend-from-report": {
      const report = findReport(action.reportId);
      const owner = report && findMember(report.targetOwnerId);
      if (!report || report.status !== "open" || !owner || owner.role) return state;
      const reason = action.note.trim() || "Community guidelines violation";
      return {
        ...state, counter,
        members: updateMember(owner.id, { suspended: { reason, at: now } }),
        reports: updateReport(report.id, closed(reason, "user_suspended")),
        audit: [log({ action: "user_suspended", targetUserId: owner.id, note: reason }), ...state.audit],
      };
    }
    case "resolve":
    case "dismiss": {
      const report = findReport(action.reportId);
      if (!report || report.status !== "open") return state;
      const status = action.type === "resolve" ? "resolved" : "dismissed";
      return {
        ...state, counter,
        reports: updateReport(report.id, closed(action.note, "none", status)),
        audit: [log({ action: "report_" + status, targetUserId: report.targetOwnerId, note: action.note.trim() || undefined }), ...state.audit],
      };
    }
    case "reopen": {
      const report = findReport(action.reportId);
      if (!report || report.status === "open") return state;
      return {
        ...state, counter,
        reports: updateReport(report.id, { status: "open", action: undefined, note: undefined, resolvedBy: undefined, resolvedAt: undefined }),
        audit: [log({ action: "report_reopened", targetUserId: report.targetOwnerId }), ...state.audit],
      };
    }
    case "suspend": {
      const member = findMember(action.memberId);
      // Same rules as the real system: no suspending yourself or other staff.
      if (!member || member.id === state.you || member.role || member.suspended || !action.reason.trim()) return state;
      return {
        ...state, counter,
        members: updateMember(member.id, { suspended: { reason: action.reason.trim(), at: now } }),
        audit: [log({ action: "user_suspended", targetUserId: member.id, note: action.reason.trim() }), ...state.audit],
      };
    }
    case "unsuspend": {
      const member = findMember(action.memberId);
      if (!member?.suspended) return state;
      return {
        ...state, counter,
        members: updateMember(member.id, { suspended: undefined }),
        audit: [log({ action: "user_unsuspended", targetUserId: member.id }), ...state.audit],
      };
    }
    case "grant-admin": {
      const member = findMember(action.memberId);
      if (!member || member.role || member.suspended) return state;
      return {
        ...state, counter,
        members: updateMember(member.id, { role: "admin" }),
        audit: [log({ action: "admin_granted", targetUserId: member.id }), ...state.audit],
      };
    }
    case "revoke-admin": {
      const member = findMember(action.memberId);
      // A superadmin can never be removed from inside the app.
      if (!member || member.role !== "admin") return state;
      return {
        ...state, counter,
        members: updateMember(member.id, { role: undefined }),
        audit: [log({ action: "admin_revoked", targetUserId: member.id }), ...state.audit],
      };
    }
    case "simulate-report": {
      const template = SAMPLE_INCOMING[(counter - 1) % SAMPLE_INCOMING.length];
      const report: DemoReport = {
        id: "live-report-" + counter,
        reporterId: template.reporter,
        targetOwnerId: template.owner,
        targetType: template.targetType,
        reason: template.reason,
        preview: template.preview,
        details: template.details,
        status: "open",
        createdAt: now,
      };
      return { ...state, counter, reports: [report, ...state.reports] };
    }
  }
}
