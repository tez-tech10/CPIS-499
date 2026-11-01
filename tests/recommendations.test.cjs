const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
require.extensions[".ts"] = (module, file) =>
  module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, file);

const { normalizeTmdbMedia } = require("../src/lib/media-model.ts");
const { normalizeRating } = require("../src/lib/ratings.ts");
const { RECOMMENDATION_TYPES, RECOMMENDATION_GENRES, RECOMMENDATION_WEIGHTS: W, getCandidateId, hasValidProviderIdentity } = require("../src/lib/recommendations/model.ts");
const { normalizeRecommendationPreferences } = require("../src/lib/recommendations/client.ts");
const { buildPreferenceProfile, activityPreferenceSignal, ratingPreferenceSignal, personalizationProgress } = require("../src/lib/recommendations/preferences.ts");
const { rankCandidates, calculateRecommendationScore } = require("../src/lib/recommendations/scoring.ts");

// Pure test metadata uses real provider identities. No application data service
// is replaced: the browser and Firestore journeys use the Firebase emulators.
function movie(id, genres, extras = {}) {
  return { id: String(id), source: "tmdb", sourceMediaType: "movie", sourceId: String(id), type: "movie", title: "Fixture title " + id, description: "", imageUrl: "https://image.tmdb.org/t/p/w500/fixture.jpg", genres, year: 2026, ...extras };
}
function candidate(media) { return { ...media, candidateId: getCandidateId(media) }; }

test("TV, anime, and game interests include provider genres and survive preference normalization", () => {
  for (const genre of ["Animation", "Kids", "News", "Soap", "Talk", "Western"])
    assert.ok(RECOMMENDATION_GENRES.tv.includes(genre));
  for (const genre of ["History", "Horror", "Music", "Romance", "Thriller", "TV Movie", "War & Politics"])
    assert.ok(RECOMMENDATION_GENRES.anime.includes(genre));
  for (const genre of ["Casual", "Arcade", "Massively Multiplayer", "Fighting", "Board Games", "Card", "Educational"])
    assert.ok(RECOMMENDATION_GENRES.game.includes(genre));

  const preferences = normalizeRecommendationPreferences({ interests: {
    tv: ["News"], anime: ["Horror"], game: ["Casual"],
  } });
  assert.deepEqual(preferences.interests, { tv: ["News"], anime: ["Horror"], game: ["Casual"] });
});

test("new and skipped users get an honest provider fallback without invented preferences", () => {
  const profile = buildPreferenceProfile([]);
  for (const type of RECOMMENDATION_TYPES) {
    assert.equal(profile.categories[type].mode, "popular");
    assert.equal(profile.categories[type].interactionCount, 0);
    assert.deepEqual(profile.categories[type].genreWeights, {});
  }
  const result = rankCandidates([
    candidate(movie(27205, ["Science Fiction"], { externalRating: 8.8, externalRatingCount: 5000, popularity: 500 })),
    candidate(movie(550, ["Drama"], { externalRating: 7, externalRatingCount: 500, popularity: 100 })),
  ], profile, "movie", 8, 2026);
  assert.equal(result[0].media.sourceId, "27205");
  assert.match(result[0].reason, /media provider/);
  assert.doesNotMatch(result[0].reason, /your interest|you selected/);
  assert.deepEqual(rankCandidates([], profile, "music"), []);
});

test("onboarding affects supported genres and explanations use the actual selection", () => {
  const profile = buildPreferenceProfile([], { movie: ["Science Fiction"] });
  assert.equal(profile.categories.movie.mode, "onboarding");
  const results = rankCandidates([
    candidate(movie(27205, ["Science Fiction", "Thriller"])),
    candidate(movie(694, ["Horror"])),
  ], profile, "movie", 8, 2026);
  assert.equal(results[0].media.sourceId, "27205");
  assert.match(results[0].reason, /Science Fiction.*you selected/);
  assert.doesNotMatch(results[0].reason, /Thriller/);
  assert.deepEqual(profile.categories.anime.genreWeights, {});
});

test("strong science-fiction ratings outweigh unrelated popularity and share the canonical rating scale", () => {
  const media = [movie(27205, ["Science Fiction"]), movie(157336, ["Science Fiction"]), movie(603, ["Science Fiction"])];
  const profile = buildPreferenceProfile(media.map((item) => ({ media: item, rating10: 10, status: "completed" })));
  const matches = rankCandidates([
    candidate(movie(335984, ["Science Fiction"], { externalRating: 1, externalRatingCount: 1, popularity: 1 })),
    candidate(movie(694, ["Horror"], { externalRating: 10, externalRatingCount: 10000, popularity: 100000 })),
  ], profile, "movie", 8, 2026);
  assert.equal(matches[0].media.sourceId, "335984");
  assert.match(matches[0].reason, /Science Fiction/);
  const legacy = buildPreferenceProfile([{ media: media[0], rating10: normalizeRating({ rating: 4 }) }]);
  const canonical = buildPreferenceProfile([{ media: media[0], rating10: normalizeRating({ rating: 8, ratingVersion: 2 }) }]);
  assert.deepEqual(legacy, canonical);
});

test("a low Horror rating overrides completion/favorites/likes and penalizes related candidates", () => {
  const activity = { media: movie(694, ["Horror"]), rating10: 1, status: "completed", favorite: true, reviewed: true, likedContent: true };
  assert.equal(activityPreferenceSignal(activity), W.ratingVeryNegative);
  const profile = buildPreferenceProfile([activity], { movie: ["Horror"] });
  assert.ok(profile.categories.movie.genreWeights.horror < 0);
  const results = rankCandidates([
    candidate(movie(138843, ["Horror"])),
    candidate(movie(550, ["Drama"])),
    candidate(activity.media),
  ], profile, "movie", 8, 2026);
  assert.deepEqual(results.map((result) => result.media.sourceId), ["550", "138843"]);
  assert.doesNotMatch(results[1].reason, /interest in Horror|Horror.*selected/);
});

test("dropped and consumed titles, existing ratings, favorites and dismissed IDs are excluded", () => {
  const activities = [
    { media: movie(550, ["Drama"]), status: "watched" },
    { media: movie(694, ["Horror"]), status: "dropped", favorite: true, rating10: 10 },
    { media: movie(27205, ["Science Fiction"]), status: "watching" },
    { media: movie(603, ["Science Fiction"]), rating10: 5 },
    { media: movie(157336, ["Science Fiction"]), favorite: true },
    { media: movie(335984, ["Science Fiction"]), status: "plan_to" },
  ];
  assert.ok(activityPreferenceSignal(activities[1]) < 0);
  const dismissed = candidate(movie(680, ["Crime"]));
  const profile = buildPreferenceProfile(activities, {}, [dismissed.candidateId]);
  const results = rankCandidates([...activities.map((activity) => candidate(activity.media)), dismissed], profile, "movie", 8, 2026);
  assert.deepEqual(results.map((result) => result.media.sourceId), ["335984"]);
  assert.ok(profile.categories.movie.plannedIds.includes("tmdb:movie:335984"));
});

test("duplicates are consolidated and title signals stay bounded as onboarding fades", () => {
  const media = movie(27205, ["Science Fiction", "Thriller"]);
  const profile = buildPreferenceProfile([
    { media, rating10: 10, favorite: true, status: "completed" },
    { media, likedContent: true, reviewed: true },
  ]);
  assert.equal(profile.categories.movie.interactionCount, 1);
  assert.equal(profile.excludedIds.length, 1);
  assert.equal(activityPreferenceSignal({ media, rating10: 10, favorite: true, status: "completed", likedContent: true, reviewed: true }), W.maxTitleSignal);
  assert.ok(activityPreferenceSignal({ media, rating10: 10, favorite: true, status: "completed" }) > activityPreferenceSignal({ media, status: "plan_to" }));
  assert.equal(activityPreferenceSignal({ media, rating10: 5, status: "completed" }), 0);
  assert.ok(personalizationProgress(0).onboardingWeight > personalizationProgress(4).onboardingWeight);
  assert.ok(personalizationProgress(4).onboardingWeight > personalizationProgress(10).onboardingWeight);
  assert.ok(personalizationProgress(10).onboardingWeight > personalizationProgress(15).onboardingWeight);
  assert.ok(personalizationProgress(4).behaviorWeight < personalizationProgress(15).behaviorWeight);
  const many = buildPreferenceProfile(Array.from({ length: 60 }, (_, index) => ({
    media: movie(1000 + index, ["Science Fiction"]), rating10: 10, favorite: true,
  })), { movie: ["Science Fiction"] });
  assert.ok(many.categories.movie.genreWeights["science fiction"] <= W.maxGenreSignal);
});

test("Anime behavior and film genre aliases improve only Anime, with TV endpoint identity preserved", () => {
  const titan = normalizeTmdbMedia({ id: 1429, name: "Attack on Titan", original_language: "ja", genre_ids: [16, 10759], poster_path: "/fixture.jpg" }, "tv");
  const onePiece = normalizeTmdbMedia({ id: 37854, name: "One Piece", original_language: "ja", genre_ids: [16, 10759], poster_path: "/fixture.jpg" }, "tv");
  const film = normalizeTmdbMedia({ id: 129, title: "Spirited Away", original_language: "ja", genre_ids: [16, 14], poster_path: "/fixture.jpg" }, "movie");
  const western = normalizeTmdbMedia({ id: 456, name: "The Simpsons", original_language: "en", genre_ids: [16, 35], poster_path: "/fixture.jpg" }, "tv");
  const profile = buildPreferenceProfile([{ media: titan, rating10: 10 }, { media: film, rating10: 10 }]);
  assert.equal(titan.type, "anime");
  assert.equal(titan.sourceMediaType, "tv");
  assert.ok(profile.categories.anime.genreWeights["action adventure"] > 0);
  assert.ok(profile.categories.anime.genreWeights["sci fi fantasy"] > 0);
  assert.deepEqual(profile.categories.tv.genreWeights, {});
  assert.equal(profile.categories.tv.mode, "popular");
  const anime = rankCandidates([candidate(onePiece), candidate(western), candidate(titan)], profile, "anime", 8, 2026);
  assert.deepEqual(anime.map((result) => result.candidateId), ["tmdb:tv:37854"]);
  assert.match(anime[0].reason, /Action & Adventure/);
});

test("new media is eligible using provider metadata without community counts; malformed metadata stays finite", () => {
  const profile = buildPreferenceProfile([], { movie: ["Science Fiction"] });
  const next = candidate(movie(335984, ["Science Fiction"], { externalRating: 0, externalRatingCount: 0 }));
  assert.equal(rankCandidates([next], profile, "movie", 8, 2026).length, 1);
  const malformed = { ...next, externalRating: NaN, externalRatingCount: Infinity, popularity: NaN, year: Infinity };
  assert.ok(Number.isFinite(calculateRecommendationScore(malformed, profile.categories.movie, 2026)));
  const isolated = buildPreferenceProfile([]).categories.movie;
  const lowEvidence = calculateRecommendationScore({ ...next, externalRating: 10, externalRatingCount: 1 }, isolated, 2026);
  const supported = calculateRecommendationScore({ ...next, externalRating: 8, externalRatingCount: 500 }, isolated, 2026);
  assert.ok(supported > lowEvidence);
});

test("rankings reject mismatched IDs, cross-provider collisions and empty cards, and ties are stable", () => {
  const first = candidate(movie(550, ["Drama"]));
  const second = candidate(movie(680, ["Crime"]));
  const rawg = { ...first, type: "game", source: "rawg", sourceMediaType: "game", candidateId: "rawg:game:550" };
  assert.notEqual(first.candidateId, rawg.candidateId);
  assert.ok(hasValidProviderIdentity(rawg));
  assert.equal(hasValidProviderIdentity({ ...first, sourceId: "invented-title" }), false);
  const profile = buildPreferenceProfile([]);
  const results = rankCandidates([
    second, first, first, rawg, { ...first, candidateId: "tmdb:movie:unknown" },
    { ...first, id: "680" }, { ...second, sourceMediaType: "tv" },
    { ...second, imageUrl: "" },
  ], profile, "movie", 8, 2026);
  assert.deepEqual(results.map((result) => result.candidateId), [first.candidateId, second.candidateId]);
  assert.deepEqual(rankCandidates([second, first], profile, "movie", 8, 2026), results);
  for (const rating of [undefined, NaN, Infinity, -1, 11]) assert.equal(ratingPreferenceSignal(rating), undefined);
});

function reloadProvider() {
  // An inert value keeps tests from reading or printing real server credentials.
  process.env.TMDB_API_KEY = "unit-test-only";
  process.env.RAWG_API_KEY = "unit-test-only";
  delete require.cache[require.resolve("../src/lib/media-provider.ts")];
  delete require.cache[require.resolve("../src/lib/recommendations/candidates.ts")];
  return {
    provider: require("../src/lib/media-provider.ts"),
    candidates: require("../src/lib/recommendations/candidates.ts"),
  };
}

test("candidate discovery uses supplied real provider IDs, validates cards, shares public metadata work and handles partial failure", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (rawUrl) => {
    const url = new URL(rawUrl);
    calls.push(url);
    if (url.searchParams.get("with_genres") === "27") return { ok: false };
    return { ok: true, json: async () => ({ results: [
      { id: 27205, title: "Inception", original_language: "en", genre_ids: [878, 53], poster_path: "/real-provider-poster.jpg", vote_average: 8.4, vote_count: 30000 },
      { id: 129, title: "Spirited Away", original_language: "ja", genre_ids: [16, 14], poster_path: "/anime.jpg" },
      { id: 550, title: "No poster", original_language: "en", genre_ids: [18], poster_path: null },
    ] }) };
  };
  try {
    const { provider, candidates } = reloadProvider();
    const profile = buildPreferenceProfile([], { movie: ["Science Fiction", "Horror"] });
    const [first, concurrent] = await Promise.all([
      candidates.generateCandidates("movie", profile.categories.movie),
      candidates.generateCandidates("movie", profile.categories.movie),
    ]);
    assert.deepEqual(first, concurrent);
    assert.deepEqual(first.map((media) => media.candidateId), ["tmdb:movie:27205"]);
    assert.equal(first[0].externalRating, 8.4);
    assert.ok(calls.some((url) => url.searchParams.get("with_genres") === "878"));
    assert.ok(calls.some((url) => url.searchParams.get("with_genres") === "27"));
    assert.equal(calls.length, 3);
    await candidates.generateCandidates("movie", profile.categories.movie);
    assert.equal(calls.length, 3);
    assert.deepEqual(await provider.discoverRecommendationMedia("music"), []);
    assert.equal(calls.length, 3);
  } finally { global.fetch = originalFetch; }
});

test("Anime provider requests use animation/Japanese filters and normalize both TV and film results", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (rawUrl) => {
    const url = new URL(rawUrl);
    calls.push(url);
    const film = url.pathname.endsWith("/movie");
    return { ok: true, json: async () => ({ results: [
      { id: film ? 129 : 1429, title: film ? "Spirited Away" : undefined, name: film ? undefined : "Attack on Titan", original_language: "ja", genre_ids: [16, film ? 14 : 10759], poster_path: "/fixture.jpg" },
      { id: 456, name: "Western animation", original_language: "en", genre_ids: [16], poster_path: "/fixture.jpg" },
      { id: 110316, name: "Japanese live action", original_language: "ja", genre_ids: [18], poster_path: "/fixture.jpg" },
    ] }) };
  };
  try {
    const { candidates } = reloadProvider();
    const profile = buildPreferenceProfile([], { anime: ["Action & Adventure", "Horror"] });
    const result = await candidates.generateCandidates("anime", profile.categories.anime);
    assert.deepEqual(result.map((item) => item.candidateId), ["tmdb:tv:1429", "tmdb:movie:129"]);
    assert.ok(result.every((item) => item.type === "anime"));
    assert.equal(result[1].id, "movie-129");
    assert.ok(calls.every((url) => url.searchParams.get("with_original_language") === "ja"));
    assert.ok(calls.every((url) => url.searchParams.get("with_genres").split(/[,|]/).includes("16")));
    assert.ok(calls.some((url) => url.pathname.endsWith("/tv")));
    assert.ok(calls.some((url) => url.pathname.endsWith("/tv") && url.searchParams.get("with_genres").includes("10759")));
    assert.ok(calls.some((url) => url.pathname.endsWith("/movie") && url.searchParams.get("with_genres").includes("27")));
  } finally { global.fetch = originalFetch; }
});

test("expanded TV and game genres reach their real provider filters", async () => {
  const originalFetch = global.fetch;
  const urls = [];
  global.fetch = async (rawUrl) => {
    urls.push(new URL(rawUrl));
    return { ok: true, json: async () => ({ results: [] }) };
  };
  try {
    const { provider } = reloadProvider();
    await provider.discoverRecommendationMedia("tv", ["Animation", "News"]);
    await provider.discoverRecommendationMedia("game", ["Casual"]);
    assert.ok(urls.some((url) => url.searchParams.get("with_genres") === "16"));
    assert.ok(urls.some((url) => url.searchParams.get("with_genres") === "10763"));
    assert.ok(urls.some((url) => url.searchParams.get("genres") === "40"));
  } finally { global.fetch = originalFetch; }
});

test("RAWG genre candidates retain provider ratings and all-provider failure evicts failed cache entries", async () => {
  const originalFetch = global.fetch;
  let unavailable = true;
  let calls = 0;
  const urls = [];
  global.fetch = async (rawUrl) => {
    calls++;
    urls.push(new URL(rawUrl));
    if (unavailable) return { ok: false };
    return { ok: true, json: async () => ({ results: [
      { id: 3328, name: "The Witcher 3: Wild Hunt", genres: [{ id: 5, name: "RPG" }], background_image: "https://media.rawg.io/fixture.jpg", rating: 4.6, ratings_count: 1000, added: 40000 },
    ] }) };
  };
  try {
    const { candidates } = reloadProvider();
    const profile = buildPreferenceProfile([], { game: ["RPG"] });
    await assert.rejects(candidates.generateCandidates("game", profile.categories.game), /temporarily unavailable/);
    unavailable = false;
    const result = await candidates.generateCandidates("game", profile.categories.game);
    assert.equal(result[0].candidateId, "rawg:game:3328");
    assert.equal(result[0].externalRating, 9.2);
    assert.ok(urls.some((url) => url.searchParams.get("genres") === "5"));
    assert.equal(calls, 4);
  } finally { global.fetch = originalFetch; }
});
