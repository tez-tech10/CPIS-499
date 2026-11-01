const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");
const { doc, setDoc, getDoc, runTransaction, serverTimestamp } = require("firebase/firestore");

let env, owner, other, guest;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-yml-ratings",
    firestore: {
      rules: fs.readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
  await env.clearFirestore();
  owner = env.authenticatedContext("rating-owner").firestore();
  other = env.authenticatedContext("rating-other").firestore();
  guest = env.unauthenticatedContext().firestore();
  await setDoc(doc(owner, "users", "rating-owner"), {
    id: "rating-owner", username: "rating_owner", ratingScale: "stars",
  });
});
after(async () => { await env?.cleanup(); });

test("legacy ratings remain readable and switching scale never alters them", async () => {
  const privateRef = doc(owner, "users", "rating-owner", "ratings", "movie_old");
  await assertSucceeds(setDoc(privateRef, { mediaType: "movie", mediaId: "old", rating: 4 }));
  const profileRef = doc(owner, "users", "rating-owner");
  await assertSucceeds(setDoc(profileRef, { ratingScale: "ten" }, { merge: true }));
  assert.equal((await getDoc(privateRef)).data().rating, 4);
  await assertSucceeds(setDoc(profileRef, { ratingScale: "stars" }, { merge: true }));
  assert.equal((await getDoc(privateRef)).data().rating, 4);
  await assertFails(getDoc(doc(other, "users", "rating-owner", "ratings", "movie_old")));
  await assertFails(getDoc(doc(guest, "users", "rating-owner", "ratings", "movie_old")));
  await assertFails(setDoc(profileRef, { ratingScale: "hundred" }, { merge: true }));
});

test("new integer scores including 1, 7 and 10 save privately and publicly; invalid scores fail", async () => {
  for (const rating of [1, 7, 10]) {
    const key = `movie_new_${rating}`;
    const record = { userId: "rating-owner", mediaKey: key, mediaType: "movie", mediaId: `new_${rating}`, rating, ratingVersion: 2 };
    await assertSucceeds(setDoc(doc(owner, "users", "rating-owner", "ratings", key), record));
    await assertSucceeds(setDoc(doc(owner, "communityMedia", key, "ratings", "rating-owner"), record));
    await assertSucceeds(getDoc(doc(guest, "communityMedia", key, "ratings", "rating-owner")));
  }
  for (const [rating, ratingVersion] of [[0, 2], [11, 2], [4.5, 2], [6, 1], [4, 3], [8, undefined]]) {
    const record = { mediaType: "movie", rating, ...(ratingVersion === undefined ? {} : { ratingVersion }) };
    await assertFails(setDoc(doc(owner, "users", "rating-owner", "ratings", "invalid"), record));
  }
  await assertFails(setDoc(doc(other, "users", "rating-owner", "ratings", "foreign"), { mediaType: "movie", rating: 10, ratingVersion: 2 }));
});

test("list ratings use the same bounds and preserve valid legacy values", async () => {
  const ref = doc(owner, "users", "rating-owner", "mediaLists", "anime_1429");
  const record = { userId: "rating-owner", mediaType: "anime", mediaItemId: "1429", status: "completed", rating: 4 };
  await assertSucceeds(setDoc(ref, record));
  await assertSucceeds(setDoc(ref, { rating: 9, ratingVersion: 2 }, { merge: true }));
  assert.equal((await getDoc(ref)).data().ratingVersion, 2);
  await assertFails(setDoc(ref, { rating: 12, ratingVersion: 2 }, { merge: true }));
});

test("recommendation preferences and caches stay private and reject unbounded or unexpected fields", async () => {
  const prefs = doc(owner, "users", "rating-owner", "private", "recommendations");
  const data = { interests: { movie: ["Science Fiction"], anime: ["Animation"] }, onboardingComplete: true, dismissedIds: [], aiEnabled: false, updatedAt: serverTimestamp() };
  await assertSucceeds(setDoc(prefs, data));
  await assertSucceeds(getDoc(prefs));
  for (const db of [other, guest])
    await assertFails(getDoc(doc(db, "users", "rating-owner", "private", "recommendations")));
  await assertFails(setDoc(prefs, { ...data, interests: { movie: Array(9).fill("Action") } }));
  await assertFails(setDoc(prefs, { ...data, dismissedIds: Array(201).fill("tmdb:movie:1") }));
  await assertFails(setDoc(prefs, { ...data, exposedEmail: "private@example.test" }));
  const cache = doc(owner, "users", "rating-owner", "private", "recommendationCache");
  const cached = { signature: "activity-signature", generatedAt: new Date().toISOString(), engine: "deterministic", items: [{ candidateId: "tmdb:movie:1", score: 1, reason: "Popular in your selected genres." }], modes: { movie: "interests" } };
  await assertSucceeds(setDoc(cache, cached));
  await assertSucceeds(getDoc(cache));
  for (const db of [other, guest])
    await assertFails(getDoc(doc(db, "users", "rating-owner", "private", "recommendationCache")));
  await assertFails(setDoc(cache, { ...cached, items: Array(26).fill(cached.items[0]) }));
  await assertFails(setDoc(cache, { ...cached, signature: "s".repeat(129) }));
  await assertFails(getDoc(doc(owner, "users", "rating-owner", "private", "account")));
});

test("saving interests replaces obsolete preference fields without losing valid dismissals", async () => {
  const prefs = doc(owner, "users", "rating-owner", "private", "recommendations");
  const oldData = {
    interests: { movie: ["Drama"] },
    onboardingComplete: true,
    dismissedIds: ["tmdb:movie:123"],
    aiEnabled: false,
    obsoleteField: "no longer allowed by the current rules",
  };
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "users", "rating-owner", "private", "recommendations"), oldData);
  });

  await assertFails(runTransaction(owner, async (transaction) => {
    const snapshot = await transaction.get(prefs);
    transaction.set(prefs, { ...snapshot.data(), ...{
      interests: { movie: ["Comedy"] },
      updatedAt: serverTimestamp(),
    } }, { merge: true });
  }));

  await assertSucceeds(runTransaction(owner, async (transaction) => {
    const snapshot = await transaction.get(prefs);
    transaction.set(prefs, {
      interests: { movie: ["Comedy"] },
      onboardingComplete: true,
      dismissedIds: snapshot.data().dismissedIds,
      aiEnabled: false,
      updatedAt: serverTimestamp(),
    });
  }));

  const saved = (await getDoc(prefs)).data();
  assert.deepEqual(saved.dismissedIds, ["tmdb:movie:123"]);
  assert.equal(saved.obsoleteField, undefined);
  assert.deepEqual(saved.interests, { movie: ["Comedy"] });
});
