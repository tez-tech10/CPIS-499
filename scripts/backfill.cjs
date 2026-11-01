// Read-only by default. Run during a maintenance window with a database backup.
const { initializeApp, applicationDefault } = require("firebase-admin/app");
const {
  getFirestore,
  FieldValue,
  Timestamp,
} = require("firebase-admin/firestore");
const projectId = process.argv
  .find((arg) => arg.startsWith("--project="))
  ?.slice(10);
if (!projectId)
  throw new Error(
    "Specify --project=YOUR_PROJECT. Dry run is the default; --apply enables writes.",
  );
initializeApp({ projectId, credential: applicationDefault() });
const db = getFirestore();
const apply = process.argv.includes("--apply");
(async () => {
  let posts = 0,
    likes = 0,
    profiles = 0;
  for await (const post of db.collection("posts").stream()) {
    const reactions = await post.ref.collection("likes").get();
    posts++;
    likes += reactions.size;
    if (apply) {
      await post.ref.set(
        {
          likesCount: reactions.size,
          ...(!post.get("createdAt")
            ? { createdAt: post.get("updatedAt") || Timestamp.fromMillis(0) }
            : {}),
        },
        { merge: true },
      );
      for (const reaction of reactions.docs)
        await db
          .doc("users/" + reaction.id + "/likes/" + post.id)
          .set(
            {
              userId: reaction.id,
              postId: post.id,
              createdAt: reaction.get("createdAt") || Timestamp.fromMillis(0),
            },
            { merge: true },
          );
    }
  }
  for await (const profile of db.collection("users").stream()) {
    profiles++;
    if (apply && profile.get("email")) {
      // Preserve the old email privately before removing it from the public document.
      const batch = db.batch();
      batch.set(
        profile.ref.collection("private").doc("account"),
        { legacyEmail: profile.get("email") },
        { merge: true },
      );
      batch.update(profile.ref, { email: FieldValue.delete() });
      await batch.commit();
    }
  }
  console.log(
    JSON.stringify({
      mode: apply ? "applied" : "dry-run",
      posts,
      likes,
      profiles,
    }),
  );
})().catch((error) => {
  console.error("Backfill failed:", error.code || error.message);
  process.exitCode = 1;
});
