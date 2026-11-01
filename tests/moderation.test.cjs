// Unit tests for pure moderation helpers (no emulator needed).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText,
    file,
  );
const {
  reportIdFor,
  targetHref,
  targetPaths,
  previewOf,
  REPORT_REASONS,
} = require("../src/lib/moderation.ts");

test("report IDs are deterministic, slash-free and start with the reporter", () => {
  const target = {
    type: "reply",
    path: targetPaths.reply("p1", "c1", "r1"),
    ownerId: "alice",
  };
  const id = reportIdFor("bob", target);
  assert.equal(id, "bob__reply__posts~p1~comments~c1~replies~r1");
  assert.equal(id, reportIdFor("bob", target), "same target → same ID");
  assert.ok(!id.includes("/"), "Firestore IDs cannot contain slashes");
  assert.notEqual(id, reportIdFor("carol", target), "different reporters differ");
});

test("target links point moderators to the right page", () => {
  assert.equal(targetHref("post", "posts/p1"), "/posts/p1");
  assert.equal(targetHref("comment", "posts/p1/comments/c1"), "/posts/p1");
  assert.equal(targetHref("reply", "posts/p1/comments/c1/replies/r1"), "/posts/p1");
  assert.equal(targetHref("user", "users/u1"), "/profile/u1");
  assert.equal(targetHref("review", "reviews/u1_movie_1"), null);
});

test("previews collapse whitespace and stay within the rule limit", () => {
  assert.equal(previewOf("  hello \n\n world  "), "hello world");
  assert.equal(previewOf(undefined), "");
  const long = previewOf("x".repeat(1000));
  assert.ok(long.length <= 300, "rules cap previews at 300 characters");
  assert.ok(long.endsWith("…"));
});

test("client reasons match the reasons allowed by the security rules", () => {
  const rules = fs.readFileSync("firestore.rules", "utf8");
  const match = rules.match(/reason in \[([^\]]+)\]/);
  assert.ok(match, "rules list allowed reasons");
  const allowed = match[1].split(",").map((s) => s.trim().replace(/'/g, ""));
  assert.deepEqual(Object.keys(REPORT_REASONS).sort(), allowed.sort());
});

test("rate limiter allows a burst, blocks the excess, then resets", () => {
  const { createRateLimiter } = require("../src/lib/rate-limit.ts");
  let clock = 0;
  const check = createRateLimiter(3, 1000, () => clock);
  assert.equal(check("a").allowed, true);
  assert.equal(check("a").allowed, true);
  assert.equal(check("a").allowed, true);
  const blocked = check("a");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfter, 1);
  assert.equal(check("b").allowed, true, "other clients are unaffected");
  clock = 1000;
  assert.equal(check("a").allowed, true, "window resets");
});
