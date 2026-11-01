const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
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
  filterLibrary,
  normalizeTmdbType,
  normalizeStatus,
  canReadLikes,
} = require("../src/lib/media-model.ts");
test("media and status filters compose across five categories", () => {
  const items = [
    { mediaType: "movie", status: "completed" },
    { mediaType: "game", status: "dropped" },
    { mediaType: "tv", status: "consuming" },
    { mediaType: "anime", status: "plan_to" },
    { mediaType: "music", status: "consuming", favorite: true },
  ];
  assert.deepEqual(filterLibrary(items, "movie", "watched"), [items[0]]);
  assert.deepEqual(filterLibrary(items, "game", "dropped"), [items[1]]);
  assert.deepEqual(filterLibrary(items, "movie", "dropped"), []);
  assert.deepEqual(filterLibrary(items, "anime", "plan_to"), [items[3]]);
  assert.equal(filterLibrary(items, "all", "all").length, 5);
  assert.deepEqual(filterLibrary(items, "all", "favorites"), [items[4]]);
});
test("Japanese animation is classified consistently without leaking other TV", () => {
  assert.equal(
    normalizeTmdbType({
      media_type: "tv",
      original_language: "ja",
      genre_ids: [16],
    }),
    "anime",
  );
  assert.equal(
    normalizeTmdbType({
      media_type: "tv",
      original_language: "en",
      genre_ids: [16],
    }),
    "tv",
  );
  assert.equal(
    normalizeTmdbType({ media_type: "movie", original_language: "en" }),
    "movie",
  );
  assert.equal(
    normalizeTmdbType({ genres: [{ id: 16 }], origin_country: ["JP"] }),
    "anime",
  );
  assert.equal(normalizeStatus("Want to Watch"), "plan_to");
});
test("private likes are owner-only; public likes permit guests", () => {
  assert.equal(canReadLikes("a", "a", false), true);
  assert.equal(canReadLikes("a", "b", false), false);
  assert.equal(canReadLikes("a", undefined, false), false);
  assert.equal(canReadLikes("a", undefined, true), true);
});

const {
  normalizeTmdbMedia,
  getTmdbReference,
  getMediaKeys,
  normalizeStoredMedia,
  uniqueLibraryItems,
} = require("../src/lib/media-model.ts");
const titan = {
  id: 1429,
  name: "Attack on Titan",
  media_type: "tv",
  genre_ids: [16, 10765, 10759],
  original_language: "ja",
  origin_country: ["JP"],
};
test("TMDB search and details normalize to the same anime identity and API source", () => {
  const search = normalizeTmdbMedia(titan);
  const detail = normalizeTmdbMedia(
    {
      ...titan,
      media_type: undefined,
      genre_ids: undefined,
      genres: [{ id: 16, name: "Animation" }],
    },
    "tv",
  );
  for (const item of [search, detail]) {
    assert.equal(item.type, "anime");
    assert.equal(item.source, "tmdb");
    assert.equal(item.sourceMediaType, "tv");
    assert.equal(item.sourceId, "1429");
    assert.deepEqual(getTmdbReference(item.type, item.id), {
      sourceMediaType: "tv",
      sourceId: "1429",
    });
    assert.deepEqual(getMediaKeys(item), ["anime_1429", "tv_1429"]);
  }
});
test("Western animation and Japanese live action remain TV; sparse metadata is not guessed", () => {
  for (const id of [456, 94605, 95557])
    assert.equal(
      normalizeTmdbMedia({
        id,
        genre_ids: [16],
        original_language: "en",
        origin_country: ["US"],
      }).type,
      "tv",
    );
  assert.equal(
    normalizeTmdbMedia({
      id: 110316,
      genre_ids: [9648, 18, 10759],
      original_language: "ja",
      origin_country: ["JP"],
    }).type,
    "tv",
  );
  assert.equal(
    normalizeTmdbMedia({ id: 123, name: "Anime-looking title" }).type,
    "tv",
  );
  assert.equal(normalizeTmdbType({ media_type: "tv" }, "movie"), "tv");
});
test("anime films keep compatible IDs and cannot collide with TV anime", () => {
  const film = normalizeTmdbMedia({ ...titan, media_type: "movie" });
  assert.equal(film.id, "movie-1429");
  assert.equal(film.sourceMediaType, "movie");
  assert.deepEqual(getTmdbReference(film.type, film.id), {
    sourceMediaType: "movie",
    sourceId: "1429",
  });
  assert.deepEqual(getMediaKeys(film), ["anime_movie-1429", "movie_1429"]);
});
test("legacy TV anime normalizes without deleting history, document ID, rating or favorites", () => {
  const original = {
    id: "old-random-document",
    mediaItemId: "1429",
    mediaType: "tv",
    status: "watching",
    favorite: true,
    rating: 4,
    addedAt: 123,
    updatedAt: 456,
  };
  const normalized = normalizeStoredMedia(original, normalizeTmdbMedia(titan));
  assert.equal(original.mediaType, "tv");
  assert.equal(normalized.id, original.id);
  for (const field of ["status", "favorite", "rating", "addedAt", "updatedAt"])
    assert.equal(normalized[field], original[field]);
  assert.equal(normalized.mediaType, "anime");
  const refreshed = JSON.parse(JSON.stringify(normalized));
  assert.deepEqual(filterLibrary([refreshed], "anime", "consuming"), [
    refreshed,
  ]);
  assert.deepEqual(filterLibrary([refreshed], "tv", "consuming"), []);
  assert.deepEqual(filterLibrary([refreshed], "anime", "favorites"), [
    refreshed,
  ]);
  assert.equal(
    uniqueLibraryItems([refreshed, { ...refreshed, id: "duplicate" }]).length,
    1,
  );
});
