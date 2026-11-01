// Security-rule tests for roles, reports, suspensions and the audit log.
// Run with: npm run test:rules  (starts the Firestore emulator)
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");
const {
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  addDoc,
  collection,
  serverTimestamp,
} = require("firebase/firestore");

let env;
// super = superadmin, mod = admin, alice/bob = members, guest = signed out
const db = (uid) =>
  uid
    ? env.authenticatedContext(uid).firestore()
    : env.unauthenticatedContext().firestore();

const report = (overrides = {}) => ({
  reporterId: "bob",
  targetType: "post",
  targetPath: "posts/p1",
  targetOwnerId: "alice",
  reason: "spam",
  details: "Repeated advertising",
  preview: "Buy followers now",
  status: "open",
  createdAt: serverTimestamp(),
  ...overrides,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-yml-moderation",
    firestore: {
      rules: fs.readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const admin = context.firestore();
    for (const uid of ["super", "mod", "alice", "bob", "carol"])
      await setDoc(doc(admin, "users", uid), { id: uid, username: uid });
    await setDoc(doc(admin, "roles", "super"), { role: "superadmin" });
    await setDoc(doc(admin, "roles", "mod"), { role: "admin" });
    await setDoc(doc(admin, "posts", "p1"), {
      userId: "alice",
      content: "Buy followers now",
      visibility: "public",
      likesCount: 0,
    });
    await setDoc(doc(admin, "posts", "private1"), {
      userId: "alice",
      content: "Private thoughts",
      visibility: "private",
      likesCount: 0,
    });
    await setDoc(doc(admin, "posts", "p1", "comments", "c1"), {
      userId: "carol",
      postId: "p1",
      content: "Rude comment",
    });
    await setDoc(doc(admin, "reviews", "carol_movie_1"), {
      userId: "carol",
      mediaKey: "movie_1",
      mediaType: "movie",
      content: "Spam review",
    });
  });
});

after(async () => env?.cleanup());

// ---------- Roles ----------
test("members cannot make themselves admin or superadmin", async () => {
  await assertFails(setDoc(doc(db("alice"), "roles", "alice"), { role: "admin" }));
  await assertFails(
    setDoc(doc(db("alice"), "roles", "alice"), { role: "superadmin" }),
  );
});

test("an admin cannot grant roles; only a superadmin can grant admin", async () => {
  const grant = (actor) => ({
    role: "admin",
    grantedBy: actor,
    grantedAt: serverTimestamp(),
  });
  await assertFails(setDoc(doc(db("mod"), "roles", "alice"), grant("mod")));
  await assertSucceeds(
    setDoc(doc(db("super"), "roles", "alice"), grant("super")),
  );
});

test("nobody can grant superadmin from the app", async () => {
  await assertFails(
    setDoc(doc(db("super"), "roles", "alice"), {
      role: "superadmin",
      grantedBy: "super",
      grantedAt: serverTimestamp(),
    }),
  );
});

test("superadmin revokes admins but cannot remove a superadmin", async () => {
  await assertFails(deleteDoc(doc(db("mod"), "roles", "mod")));
  await assertSucceeds(deleteDoc(doc(db("super"), "roles", "mod")));
  await assertFails(deleteDoc(doc(db("super"), "roles", "super")));
});

test("members can read only their own role; staff can list roles", async () => {
  await assertSucceeds(getDoc(doc(db("alice"), "roles", "alice")));
  await assertFails(getDoc(doc(db("alice"), "roles", "mod")));
  await assertFails(getDocs(collection(db("alice"), "roles")));
  await assertSucceeds(getDocs(collection(db("mod"), "roles")));
});

// ---------- Reports ----------
test("a member can report content once, with a valid reason", async () => {
  const ref = doc(db("bob"), "reports", "bob__post__posts~p1");
  await assertSucceeds(setDoc(ref, report()));
  // A second report on the same target becomes an update, which members cannot do.
  await assertFails(setDoc(ref, report({ reason: "hate" })));
});

test("reports cannot be forged, self-targeted or pre-resolved", async () => {
  await assertFails(
    setDoc(doc(db("bob"), "reports", "alice__post__x"), report()),
  );
  await assertFails(
    setDoc(
      doc(db("bob"), "reports", "bob__post__a"),
      report({ reporterId: "alice" }),
    ),
  );
  await assertFails(
    setDoc(
      doc(db("alice"), "reports", "alice__post__a"),
      report({ reporterId: "alice" }),
    ),
  );
  await assertFails(
    setDoc(
      doc(db("bob"), "reports", "bob__post__b"),
      report({ status: "resolved" }),
    ),
  );
  await assertFails(
    setDoc(
      doc(db("bob"), "reports", "bob__post__c"),
      report({ reason: "i-dont-like-it" }),
    ),
  );
  await assertFails(
    setDoc(doc(db(null), "reports", "x__post__d"), report({ reporterId: "x" })),
  );
});

test("only staff can list and resolve reports; reporters see their own", async () => {
  const id = "bob__post__posts~p1";
  await assertSucceeds(setDoc(doc(db("bob"), "reports", id), report()));
  await assertSucceeds(getDoc(doc(db("bob"), "reports", id)));
  await assertFails(getDoc(doc(db("alice"), "reports", id)));
  await assertFails(getDocs(collection(db("bob"), "reports")));
  await assertSucceeds(getDocs(collection(db("mod"), "reports")));
  const resolution = (actor) => ({
    status: "resolved",
    action: "content_removed",
    resolutionNote: "Spam removed",
    resolvedBy: actor,
    resolvedAt: serverTimestamp(),
  });
  await assertFails(updateDoc(doc(db("bob"), "reports", id), resolution("bob")));
  await assertSucceeds(updateDoc(doc(db("mod"), "reports", id), resolution("mod")));
  // Staff cannot rewrite what was reported.
  await assertFails(
    updateDoc(doc(db("mod"), "reports", id), { reason: "other" }),
  );
});

// ---------- Content removal ----------
test("staff can remove any post, comment or review; members cannot", async () => {
  await assertFails(deleteDoc(doc(db("bob"), "posts", "p1")));
  await assertFails(deleteDoc(doc(db("bob"), "posts", "p1", "comments", "c1")));
  await assertSucceeds(deleteDoc(doc(db("mod"), "posts", "p1", "comments", "c1")));
  await assertSucceeds(deleteDoc(doc(db("mod"), "reviews", "carol_movie_1")));
  await assertSucceeds(deleteDoc(doc(db("mod"), "posts", "p1")));
});

test("staff can open a private post to review a report; members cannot", async () => {
  await assertFails(getDoc(doc(db("bob"), "posts", "private1")));
  await assertSucceeds(getDoc(doc(db("mod"), "posts", "private1")));
});

// ---------- Suspensions ----------
test("suspended members cannot post, comment or review", async () => {
  const suspension = {
    reason: "Spam",
    suspendedBy: "mod",
    createdAt: serverTimestamp(),
  };
  await assertSucceeds(setDoc(doc(db("mod"), "suspensions", "carol"), suspension));
  const carol = db("carol");
  await assertSucceeds(getDoc(doc(carol, "suspensions", "carol")));
  await assertFails(
    addDoc(collection(carol, "posts"), {
      userId: "carol",
      content: "I'm back",
      visibility: "public",
      likesCount: 0,
      createdAt: serverTimestamp(),
    }),
  );
  await assertFails(
    addDoc(collection(carol, "posts", "p1", "comments"), {
      userId: "carol",
      postId: "p1",
      content: "Still here",
      createdAt: serverTimestamp(),
    }),
  );
  await assertFails(
    setDoc(doc(carol, "reviews", "carol_movie_2"), {
      userId: "carol",
      mediaKey: "movie_2",
      mediaType: "movie",
      content: "More spam",
    }),
  );
  // Lifting the suspension restores posting.
  await assertSucceeds(deleteDoc(doc(db("mod"), "suspensions", "carol")));
  await assertSucceeds(
    addDoc(collection(carol, "posts", "p1", "comments"), {
      userId: "carol",
      postId: "p1",
      content: "Behaving now",
      createdAt: serverTimestamp(),
    }),
  );
});

test("members cannot suspend anyone, and staff cannot suspend staff", async () => {
  const suspension = (actor) => ({
    reason: "No",
    suspendedBy: actor,
    createdAt: serverTimestamp(),
  });
  await assertFails(setDoc(doc(db("bob"), "suspensions", "carol"), suspension("bob")));
  await assertFails(setDoc(doc(db("mod"), "suspensions", "super"), suspension("mod")));
  await assertFails(setDoc(doc(db("super"), "suspensions", "mod"), suspension("super")));
  await assertFails(setDoc(doc(db("carol"), "suspensions", "carol"), suspension("carol")));
});

// ---------- Audit log ----------
test("audit log is append-only and readable by superadmins only", async () => {
  const entry = (actor) => ({
    actorId: actor,
    action: "content_removed",
    targetPath: "posts/p1",
    note: "Spam",
    createdAt: serverTimestamp(),
  });
  await assertFails(addDoc(collection(db("bob"), "adminLogs"), entry("bob")));
  await assertFails(addDoc(collection(db("mod"), "adminLogs"), entry("super")));
  const ref = await assertSucceeds(
    addDoc(collection(db("mod"), "adminLogs"), entry("mod")),
  );
  await assertFails(getDocs(collection(db("mod"), "adminLogs")));
  await assertSucceeds(getDocs(collection(db("super"), "adminLogs")));
  await assertFails(updateDoc(doc(db("super"), "adminLogs", ref.id), { note: "x" }));
  await assertFails(deleteDoc(doc(db("super"), "adminLogs", ref.id)));
});
