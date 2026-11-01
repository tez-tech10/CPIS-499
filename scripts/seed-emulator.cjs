// Only writes to the local demo emulator, never the configured production project.
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
initializeApp({ projectId: "demo-yml" });
const db = getFirestore();
(async () => {
  for (const uid of ["alice", "bob", "cara"]) {
    try {
      await getAuth().createUser({
        uid,
        email: uid + "@example.test",
        password: "YmlTest123!",
        displayName: uid,
        emailVerified: false,
      });
    } catch (error) {
      if (error.code !== "auth/uid-already-exists") throw error;
    }
    await db
      .doc("users/" + uid)
      .set({
        id: uid,
        username: uid,
        bio: "Local test member",
        showLikesPublicly: false,
        showListsPublicly: uid === "bob",
        createdAt: Timestamp.now(),
      });
  }
  await db
    .doc("posts/bob-post")
    .set({
      userId: "bob",
      content: "A film worth discussing.",
      createdAt: Timestamp.now(),
      likesCount: 0,
      visibility: "public",
      taggedMedia: [{ id: "27205", type: "movie", title: "Inception" }],
      taggedMediaKeys: ["movie_27205"],
    });
  await db
    .doc("posts/cara-post")
    .set({
      userId: "cara",
      content: "Planning my next anime watch.",
      createdAt: Timestamp.now(),
      likesCount: 0,
      visibility: "public",
    });
  for (const [from, to] of [
    ["alice", "bob"],
    ["bob", "cara"],
  ]) {
    const data = {
      followerId: from,
      followingId: to,
      createdAt: Timestamp.now(),
    };
    await db.doc("users/" + from + "/following/" + to).set(data);
    await db.doc("users/" + to + "/followers/" + from).set(data);
  }
  for (const [id, type, status, title] of [
    ["27205", "movie", "completed", "Inception"],
    ["3498", "game", "dropped", "Grand Theft Auto V"],
    ["1399", "tv", "consuming", "Game of Thrones"],
    ["37854", "anime", "plan_to", "One Piece"],
  ]) {
    await db
      .doc("users/bob/mediaLists/" + type + "_" + id)
      .set({
        userId: "bob",
        mediaItemId: id,
        mediaType: type,
        status,
        title,
        updatedAt: Timestamp.now(),
      });
  }
  // Moderation demo: alice is superadmin, bob is admin, cara has been reported.
  await db.doc("roles/alice").set({ role: "superadmin" });
  await db
    .doc("roles/bob")
    .set({ role: "admin", grantedBy: "alice", grantedAt: Timestamp.now() });
  await db.doc("reports/bob__post__posts~cara-post").set({
    reporterId: "bob",
    targetType: "post",
    targetPath: "posts/cara-post",
    targetOwnerId: "cara",
    reason: "spam",
    details: "Sample report for the moderation demo.",
    preview: "Planning my next anime watch.",
    status: "open",
    createdAt: Timestamp.now(),
  });
  console.log(
    "Seeded local emulator users alice (superadmin), bob (admin), cara, sample content and one open report.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
