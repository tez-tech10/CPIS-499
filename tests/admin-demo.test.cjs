// Demo admin password gate and sample data (no network, no database).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText,
    file,
  );
const {
  configuredPassword,
  passwordMatches,
  createSessionToken,
  isValidSession,
  SESSION_TTL_MS,
} = require("../src/lib/admin-demo/session.ts");
const { buildDemoDataset } = require("../src/lib/admin-demo/sample-data.ts");

const PASSWORD = "river-cactus-lamp-orbit";
const now = Date.UTC(2026, 10, 2, 12);

test("the demo is off unless a password of 8+ characters is configured", () => {
  assert.equal(configuredPassword({}), null);
  assert.equal(configuredPassword({ ADMIN_DEMO_PASSWORD: "short" }), null);
  assert.equal(configuredPassword({ ADMIN_DEMO_PASSWORD: "  " + PASSWORD + " " }), PASSWORD);
});

test("only the exact password is accepted", () => {
  assert.equal(passwordMatches(PASSWORD, PASSWORD), true);
  assert.equal(passwordMatches(PASSWORD.toUpperCase(), PASSWORD), false);
  assert.equal(passwordMatches(PASSWORD + " ", PASSWORD), false);
  assert.equal(passwordMatches("", PASSWORD), false);
  assert.equal(passwordMatches(undefined, PASSWORD), false);
  assert.equal(passwordMatches({ password: PASSWORD }, PASSWORD), false);
  assert.equal(passwordMatches("x".repeat(500), PASSWORD), false);
});

test("a session token is valid until it expires", () => {
  const token = createSessionToken(PASSWORD, now);
  assert.equal(isValidSession(token, PASSWORD, now), true);
  assert.equal(isValidSession(token, PASSWORD, now + SESSION_TTL_MS - 1), true);
  assert.equal(isValidSession(token, PASSWORD, now + SESSION_TTL_MS), false);
});

test("forged, tampered or old-password tokens are rejected", () => {
  const token = createSessionToken(PASSWORD, now);
  const [expiry, signature] = token.split(".");
  assert.equal(isValidSession(`${Number(expiry) + 1000}.${signature}`, PASSWORD, now), false, "longer expiry");
  assert.equal(isValidSession(`${expiry}.${signature.slice(0, -2)}xx`, PASSWORD, now), false, "edited signature");
  assert.equal(isValidSession(`${expiry}`, PASSWORD, now), false, "no signature");
  assert.equal(isValidSession(`${token}.extra`, PASSWORD, now), false);
  assert.equal(isValidSession(undefined, PASSWORD, now), false);
  assert.equal(isValidSession(token, "a-new-password-123", now), false, "changing the password logs everyone out");
});

test("sample data is identical on every demo and ends today", () => {
  const a = buildDemoDataset(now), b = buildDemoDataset(now);
  assert.deepEqual(a, b);
  assert.equal(a.signupsPerDay.length, 90);
  assert.equal(a.signupsPerDay.at(-1).date, "2026-11-02");
  assert.ok(a.signupsPerDay.every((day) => day.count >= 0));
  assert.ok(a.reports.some((report) => report.status === "open"));
  assert.equal(a.members.find((member) => member.id === a.you).role, "superadmin");
  const ids = new Set(a.members.map((member) => member.id));
  assert.ok(a.reports.every((r) => ids.has(r.reporterId) && ids.has(r.targetOwnerId)), "reports reference real sample members");
});

const { demoReducer, initialDemoState } = require("../src/lib/admin-demo/demo-state.ts");
const start = () => initialDemoState(buildDemoDataset(now));

test("every simulated action writes exactly one audit entry", () => {
  let s = start();
  const before = s.audit.length;
  s = demoReducer(s, { type: "remove-content", reportId: "r1", note: "Spam" });
  s = demoReducer(s, { type: "dismiss", reportId: "r6", note: "" });
  s = demoReducer(s, { type: "grant-admin", memberId: "m5" });
  assert.equal(s.audit.length, before + 3);
  assert.equal(s.audit[0].action, "admin_granted");
  assert.equal(s.reports.find((r) => r.id === "r1").status, "resolved");
  assert.equal(s.reports.find((r) => r.id === "r1").contentRemoved, true);
});

test("demo follows the real rules: no suspending yourself or staff, no removing a superadmin", () => {
  const s = start();
  assert.equal(demoReducer(s, { type: "suspend", memberId: "m0", reason: "x" }), s, "yourself");
  assert.equal(demoReducer(s, { type: "suspend", memberId: "m2", reason: "x" }), s, "an admin");
  assert.equal(demoReducer(s, { type: "suspend", memberId: "m5", reason: "  " }), s, "a reason is required");
  assert.equal(demoReducer(s, { type: "revoke-admin", memberId: "m0" }), s, "superadmin stays");
  const suspended = demoReducer(s, { type: "suspend", memberId: "m5", reason: "Spam" });
  assert.equal(suspended.members.find((m) => m.id === "m5").suspended.reason, "Spam");
  assert.equal(demoReducer(suspended, { type: "grant-admin", memberId: "m5" }), suspended, "suspended members can't become admin");
});

test("a simulated report arrives open; closed reports can be reopened; reset restores the data", () => {
  let s = start();
  s = demoReducer(s, { type: "simulate-report" });
  assert.equal(s.reports[0].status, "open");
  s = demoReducer(s, { type: "reopen", reportId: "r9" });
  assert.equal(s.reports.find((r) => r.id === "r9").status, "open");
  const fresh = demoReducer(s, { type: "reset", data: buildDemoDataset(now) });
  assert.deepEqual(fresh, start());
});
