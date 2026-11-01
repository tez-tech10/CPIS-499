const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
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
  collection,
  query,
  where,
  orderBy,
  serverTimestamp,
  updateDoc,
  writeBatch,
} = require("firebase/firestore");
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
const { toggleLike, setFollowing } = require("../src/lib/social-actions.ts");
let env, a, b, guest;
before(async () => {
  env = await initializeTestEnvironment({
    // Keep rules fixtures separate from browser tests and reset on every run.
    projectId: "demo-yml-rules",
    firestore: {
      rules: fs.readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
  await env.clearFirestore();
  a = env.authenticatedContext("a").firestore();
  b = env.authenticatedContext("b").firestore();
  guest = env.unauthenticatedContext().firestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const uid of ["a", "b", "c"])
      await setDoc(doc(db, "users", uid), {
        id: uid,
        username: "member_" + uid,
        showLikesPublicly: false,
        showListsPublicly: false,
      });
    await setDoc(doc(db, "posts", "p"), {
      userId: "a",
      content: "A movie discussion",
      createdAt: serverTimestamp(),
      likesCount: 0,
      visibility: "public",
      taggedMediaKeys: ["movie_1"],
    });
  });
});
after(async () => {
  await env?.cleanup();
});
test("guests read public posts/profiles but cannot write", async () => {
  await assertSucceeds(
    getDocs(
      query(collection(guest, "posts"), where("visibility", "==", "public")),
    ),
  );
  await assertSucceeds(getDoc(doc(guest, "users", "a")));
  await assertFails(
    setDoc(doc(guest, "posts", "guest-post"), {
      userId: "a",
      content: "bad",
      createdAt: serverTimestamp(),
    }),
  );
  await assertFails(
    setDoc(doc(guest, "users", "a", "mediaLists", "movie_1"), {
      userId: "a",
      mediaType: "movie",
      status: "completed",
    }),
  );
});
test("follows are atomic, public, and queryable by UID", async () => {
  await assertFails(
    setDoc(doc(a, "users", "a", "following", "b"), {
      followerId: "a",
      followingId: "b",
    }),
  );
  await assertSucceeds(setFollowing(a, "a", "b", true));
  await assertSucceeds(setFollowing(b, "b", "c", true));
  assert.equal(
    (await getDocs(collection(guest, "users", "a", "following"))).docs[0].id,
    "b",
  );
  assert.equal(
    (await getDocs(collection(guest, "users", "b", "following"))).docs[0].id,
    "c",
  );
  await assertFails(setFollowing(b, "a", "c", true));
  await assertSucceeds(setFollowing(a, "a", "b", false));
});
test("likes persist and private identities cannot be read directly or enumerated", async () => {
  await assertSucceeds(toggleLike(b, "b", "p"));
  assert.equal((await getDoc(doc(guest, "posts", "p"))).data().likesCount, 1);
  await assertSucceeds(getDocs(collection(b, "users", "b", "likes")));
  await assertFails(getDocs(collection(a, "users", "b", "likes")));
  await assertFails(getDoc(doc(guest, "posts", "p", "likes", "b")));
  await assertFails(getDocs(collection(guest, "posts", "p", "likes")));
  await updateDoc(doc(b, "users", "b"), { showLikesPublicly: true });
  assert.equal(
    (await getDocs(collection(guest, "users", "b", "likes"))).size,
    1,
  );
  await updateDoc(doc(b, "users", "b"), { showLikesPublicly: false });
  await assertFails(getDocs(collection(guest, "users", "b", "likes")));
  assert.equal((await getDocs(collection(b, "users", "b", "likes"))).size, 1);
  assert.equal((await getDoc(doc(guest, "posts", "p"))).data().likesCount, 1);
  assert.equal(
    (await getDoc(doc(b, "posts", "p", "likes", "b"))).exists(),
    true,
  );
  await assertFails(updateDoc(doc(b, "posts", "p"), { likesCount: 99 }));
  const incomplete = writeBatch(b);
  incomplete.delete(doc(b, "posts", "p", "likes", "b"));
  incomplete.delete(doc(b, "users", "b", "likes", "p"));
  await assertFails(incomplete.commit());
  await assertSucceeds(toggleLike(b, "b", "p"));
  assert.equal((await getDoc(doc(guest, "posts", "p"))).data().likesCount, 0);
});
test("comments and replies survive fresh reads; identity cannot be reassigned", async () => {
  await assertSucceeds(
    setDoc(doc(b, "posts", "p", "comments", "c"), {
      postId: "p",
      userId: "b",
      content: "Comment",
      createdAt: serverTimestamp(),
    }),
  );
  await assertSucceeds(
    setDoc(doc(a, "posts", "p", "comments", "c", "replies", "r"), {
      postId: "p",
      commentId: "c",
      userId: "a",
      content: "Reply",
      createdAt: serverTimestamp(),
    }),
  );
  assert.equal(
    (await getDocs(collection(guest, "posts", "p", "comments"))).size,
    1,
  );
  assert.equal(
    (await getDocs(collection(guest, "posts", "p", "comments", "c", "replies")))
      .size,
    1,
  );
  await assertFails(
    updateDoc(doc(b, "posts", "p", "comments", "c"), { userId: "a" }),
  );
});
test("tagged posts, reviews, ratings and public library queries", async () => {
  assert.equal(
    (
      await getDocs(
        query(
          collection(guest, "posts"),
          where("visibility", "==", "public"),
          where("taggedMediaKeys", "array-contains", "movie_1"),
          orderBy("createdAt", "desc"),
        ),
      )
    ).size,
    1,
  );
  await assertSucceeds(
    setDoc(doc(a, "reviews", "a_movie_1"), {
      userId: "a",
      mediaId: "1",
      mediaType: "movie",
      mediaKey: "movie_1",
      title: "Movie",
      content: "Review",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertSucceeds(
    getDocs(
      query(
        collection(guest, "reviews"),
        where("mediaKey", "==", "movie_1"),
        orderBy("updatedAt", "desc"),
      ),
    ),
  );
  await assertFails(
    setDoc(doc(b, "reviews", "a_movie_1"), {
      userId: "a",
      mediaType: "movie",
      mediaKey: "movie_1",
      content: "forged",
    }),
  );
  await assertFails(
    setDoc(doc(a, "communityMedia", "movie_1", "ratings", "a"), {
      userId: "a",
      mediaKey: "movie_1",
      mediaType: "movie",
      rating: 6,
    }),
  );
  await assertSucceeds(
    setDoc(doc(a, "users", "a", "mediaLists", "movie_1"), {
      userId: "a",
      mediaType: "movie",
      status: "completed",
      updatedAt: serverTimestamp(),
    }),
  );
  await assertFails(getDocs(collection(guest, "users", "a", "mediaLists")));
  await updateDoc(doc(a, "users", "a"), { showListsPublicly: true });
  await assertSucceeds(getDocs(collection(guest, "users", "a", "mediaLists")));
  await updateDoc(doc(a, "users", "a"), { username: "renamed" });
  assert.equal(
    (await getDoc(doc(guest, "users", "a"))).data().username,
    "renamed",
  );
  assert.equal((await getDoc(doc(guest, "posts", "p"))).data().userId, "a");
});

test("comments and replies persist picture and GIF attachments without text", async () => {
  const image = {
    mediaUrl: "data:image/png;base64,aGVsbG8=",
    mediaType: "image",
  };
  await assertSucceeds(
    setDoc(doc(b, "posts", "p", "comments", "image"), {
      postId: "p",
      userId: "b",
      content: "",
      ...image,
      createdAt: serverTimestamp(),
    }),
  );
  const gif = {
    mediaUrl: "https://media.giphy.com/media/example/giphy.gif",
    mediaType: "gif",
  };
  await assertSucceeds(
    setDoc(doc(a, "posts", "p", "comments", "image", "replies", "gif"), {
      postId: "p",
      commentId: "image",
      userId: "a",
      content: "",
      ...gif,
      createdAt: serverTimestamp(),
    }),
  );
  assert.equal(
    (await getDoc(doc(guest, "posts", "p", "comments", "image"))).data()
      .mediaUrl,
    image.mediaUrl,
  );
  assert.equal(
    (
      await getDoc(
        doc(guest, "posts", "p", "comments", "image", "replies", "gif"),
      )
    ).data().mediaType,
    "gif",
  );
  await assertFails(
    setDoc(doc(b, "posts", "p", "comments", "bad-image"), {
      postId: "p",
      userId: "b",
      content: "",
      mediaType: "image",
      mediaUrl: "javascript:alert(1)",
    }),
  );
});
test("post privacy protects direct links, queries and nested discussions", async () => {
  const { setPostsPublic } = require("../src/lib/post-privacy.ts");
  await assertSucceeds(setPostsPublic(a, "a", false));
  await assertSucceeds(getDoc(doc(a, "posts", "p")));
  await assertFails(getDoc(doc(b, "posts", "p")));
  await assertFails(getDoc(doc(guest, "posts", "p")));
  await assertFails(getDocs(collection(guest, "posts", "p", "comments")));
  await assertFails(
    getDoc(doc(guest, "posts", "p", "comments", "image", "replies", "gif")),
  );
  assert.equal(
    (
      await getDocs(
        query(collection(guest, "posts"), where("visibility", "==", "public")),
      )
    ).size,
    0,
  );
  await assertFails(
    setDoc(doc(a, "posts", "leak"), {
      userId: "a",
      content: "private",
      createdAt: serverTimestamp(),
      likesCount: 0,
      visibility: "public",
    }),
  );
  await assertSucceeds(
    setDoc(doc(a, "posts", "private-new"), {
      userId: "a",
      content: "private",
      createdAt: serverTimestamp(),
      likesCount: 0,
      visibility: "private",
    }),
  );
  await assertSucceeds(setPostsPublic(a, "a", true));
  await assertSucceeds(getDoc(doc(guest, "posts", "p")));
  await assertSucceeds(getDoc(doc(guest, "posts", "private-new")));
});
test("missing like preference is public; explicit private remains private", async () => {
  const { deleteField } = require("firebase/firestore");
  await updateDoc(doc(b, "users", "b"), { showLikesPublicly: deleteField() });
  await toggleLike(b, "b", "p");
  assert.equal(
    (await getDocs(collection(guest, "users", "b", "likes"))).size,
    1,
  );
  await updateDoc(doc(b, "users", "b"), { showLikesPublicly: false });
  await assertFails(getDocs(collection(guest, "users", "b", "likes")));
  assert.equal((await getDocs(collection(b, "users", "b", "likes"))).size, 1);
  assert.equal((await getDoc(doc(guest, "posts", "p"))).data().likesCount, 1);
  await toggleLike(b, "b", "p");
});

test("anime saves, tags, ratings and reviews preserve domain/source and legacy history", async () => {
  const {
    normalizeTmdbMedia,
    mediaSourceFields,
    getMediaKeys,
    normalizeStoredMedia,
    filterLibrary,
  } = require("../src/lib/media-model.ts");
  const {
    savedMediaQuery,
    latestSavedMedia,
  } = require("../src/lib/saved-media.ts");
  const anime = normalizeTmdbMedia({
    id: 1429,
    name: "Attack on Titan",
    genre_ids: [16],
    original_language: "ja",
  });
  const list = doc(a, "users", "a", "mediaLists", "legacy-tv-anime");
  const original = {
    userId: "a",
    mediaItemId: "1429",
    mediaType: "tv",
    title: anime.title,
    status: "consuming",
    favorite: true,
    rating: 4,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await assertSucceeds(setDoc(list, original));
  const before = (await getDoc(list)).data();
  const existing = await getDocs(savedMediaQuery(a, "a", "mediaLists", anime));
  const saved = latestSavedMedia(
    existing.docs.map((record) => ({ ...record.data(), id: record.id })),
    anime,
  );
  assert.equal(saved.id, "legacy-tv-anime");
  const normalized = normalizeStoredMedia(saved, anime);
  assert.equal(filterLibrary([normalized], "anime", "consuming").length, 1);
  assert.equal(filterLibrary([normalized], "tv", "consuming").length, 0);
  await assertSucceeds(
    setDoc(
      list,
      {
        mediaType: anime.type,
        ...mediaSourceFields(anime),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    ),
  );
  const after = (await getDoc(list)).data();
  assert.equal(after.addedAt.toMillis(), before.addedAt.toMillis());
  assert.equal(after.favorite, true);
  assert.equal(after.rating, 4);
  assert.equal(after.status, "consuming");
  assert.equal(after.sourceMediaType, "tv");
  assert.equal(after.mediaType, "anime");
  await assertSucceeds(
    setDoc(doc(a, "posts", "anime-tag"), {
      userId: "a",
      content: "Anime discussion",
      visibility: "public",
      likesCount: 0,
      createdAt: serverTimestamp(),
      taggedMedia: [
        {
          id: anime.id,
          type: anime.type,
          title: anime.title,
          ...mediaSourceFields(anime),
        },
      ],
      taggedMediaKeys: ["anime_1429"],
    }),
  );
  await assertSucceeds(
    setDoc(doc(a, "posts", "old-anime-tag"), {
      userId: "a",
      content: "Older discussion",
      visibility: "public",
      likesCount: 0,
      createdAt: serverTimestamp(),
      taggedMedia: [{ id: "1429", type: "tv", title: anime.title }],
      taggedMediaKeys: ["tv_1429"],
    }),
  );
  const posts = await assertSucceeds(
    getDocs(
      query(
        collection(guest, "posts"),
        where("visibility", "==", "public"),
        where("taggedMediaKeys", "array-contains-any", getMediaKeys(anime)),
        orderBy("createdAt", "desc"),
      ),
    ),
  );
  assert.deepEqual(posts.docs.map((record) => record.id).sort(), [
    "anime-tag",
    "old-anime-tag",
  ]);
  const review = {
    userId: "a",
    mediaId: anime.id,
    mediaType: anime.type,
    mediaKey: "anime_1429",
    ...mediaSourceFields(anime),
    title: anime.title,
    content: "Great show",
    updatedAt: serverTimestamp(),
  };
  await assertSucceeds(setDoc(doc(a, "reviews", "a_anime_1429"), review));
  await assertSucceeds(
    setDoc(doc(a, "reviews", "a_tv_1429"), { ...review, mediaKey: "tv_1429" }),
  );
  const reviews = await assertSucceeds(
    getDocs(
      query(
        collection(guest, "reviews"),
        where("mediaKey", "in", getMediaKeys(anime)),
        orderBy("updatedAt", "desc"),
      ),
    ),
  );
  assert.equal(reviews.size, 2);
  await assertSucceeds(
    setDoc(doc(a, "users", "a", "ratings", "tv_1429"), {
      mediaId: "1429",
      mediaType: "tv",
      rating: 5,
    }),
  );
  const privateRatings = await getDocs(
    savedMediaQuery(a, "a", "ratings", anime),
  );
  assert.equal(privateRatings.size, 1);
  assert.equal(
    (
      await getDocs(
        collection(guest, "communityMedia", "anime_1429", "ratings"),
      )
    ).size,
    0,
  );
  await assertSucceeds(
    setDoc(doc(a, "communityMedia", "anime_1429", "ratings", "a"), {
      userId: "a",
      mediaId: anime.id,
      mediaType: anime.type,
      mediaKey: "anime_1429",
      rating: 4,
      ...mediaSourceFields(anime),
    }),
  );
});

test("rating versions preserve legacy scores and reject invalid canonical scores", async () => {
  const { normalizeRating, averageNormalizedRatings } = require("../src/lib/ratings.ts");
  const legacy = doc(a, "users", "a", "ratings", "movie_rating-legacy");
  const current = doc(b, "users", "b", "ratings", "movie_rating-current");
  await assertSucceeds(setDoc(legacy, { mediaId: "rating-mixed", mediaType: "movie", rating: 4 }));
  await assertSucceeds(setDoc(current, { mediaId: "rating-mixed", mediaType: "movie", rating: 9, ratingVersion: 2 }));
  assert.equal(normalizeRating((await getDoc(legacy)).data()), 8);
  assert.equal(normalizeRating((await getDoc(current)).data()), 9);
  await assertFails(getDoc(doc(b, "users", "a", "ratings", "movie_rating-legacy")));
  await assertFails(getDoc(doc(guest, "users", "a", "ratings", "movie_rating-legacy")));
  for (const invalid of [
    { rating: 6 },
    { rating: 0, ratingVersion: 2 },
    { rating: 11, ratingVersion: 2 },
    { rating: 7.5, ratingVersion: 2 },
    { rating: 4, ratingVersion: 3 },
  ]) {
    await assertFails(setDoc(current, { mediaType: "movie", ...invalid }));
  }
  for (const value of [1, 7, 10]) {
    await assertSucceeds(setDoc(current, { mediaType: "movie", rating: value, ratingVersion: 2 }));
    assert.equal(normalizeRating((await getDoc(current)).data()), value);
  }
  const communityPath = ["communityMedia", "movie_rating-mixed", "ratings"];
  // Public community votes are created explicitly; reading private legacy history never publishes it.
  assert.equal((await getDocs(collection(guest, ...communityPath))).size, 0);
  await assertSucceeds(setDoc(doc(a, ...communityPath, "a"), {
    userId: "a", mediaKey: "movie_rating-mixed", mediaType: "movie", rating: 4,
  }));
  await assertSucceeds(setDoc(doc(b, ...communityPath, "b"), {
    userId: "b", mediaKey: "movie_rating-mixed", mediaType: "movie", rating: 9, ratingVersion: 2,
  }));
  const votes = (await getDocs(collection(guest, ...communityPath))).docs.map(record => record.data());
  assert.deepEqual(averageNormalizedRatings(votes), { average: 8.5, count: 2 });
  await assertFails(setDoc(doc(a, ...communityPath, "b"), {
    userId: "b", mediaKey: "movie_rating-mixed", mediaType: "movie", rating: 10, ratingVersion: 2,
  }));
});

test("changing rating presentation leaves private, list and public votes unchanged", async () => {
  const { normalizeRating, formatRating } = require("../src/lib/ratings.ts");
  const privateVote = doc(a, "users", "a", "ratings", "movie_rating-switch");
  const publicVote = doc(a, "communityMedia", "movie_rating-switch", "ratings", "a");
  const listItem = doc(a, "users", "a", "mediaLists", "movie_rating-switch");
  const batch = writeBatch(a);
  batch.set(privateVote, { mediaId: "rating-switch", mediaType: "movie", rating: 7, ratingVersion: 2 });
  batch.set(publicVote, { userId: "a", mediaKey: "movie_rating-switch", mediaType: "movie", rating: 7, ratingVersion: 2 });
  batch.set(listItem, { userId: "a", mediaItemId: "rating-switch", mediaType: "movie", status: "completed", rating: 7, ratingVersion: 2 });
  await assertSucceeds(batch.commit());
  for (const scale of ["ten", "stars", "ten"]) {
    await assertSucceeds(updateDoc(doc(a, "users", "a"), { ratingScale: scale }));
    for (const reference of [privateVote, publicVote, listItem]) {
      const stored = (await getDoc(reference)).data();
      assert.equal(stored.rating, 7);
      assert.equal(stored.ratingVersion, 2);
      assert.equal(formatRating(normalizeRating(stored), scale), scale === "stars" ? "3.5 / 5" : "7 / 10");
    }
  }
  await assertFails(updateDoc(doc(a, "users", "a"), { ratingScale: "invalid" }));
  await assertFails(updateDoc(doc(b, "users", "a"), { ratingScale: "stars" }));
  await assertSucceeds(updateDoc(doc(a, "users", "a"), { ratingScale: "stars" }));
});
