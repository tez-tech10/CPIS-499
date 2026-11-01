const { test } = require("node:test");
const assert = require("node:assert/strict");
const { generateKeyPairSync, sign } = require("node:crypto");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText, file);
const { createTokenVerifier } = require("../src/lib/recommendations/server-auth.ts");
const { RecommendationMemo, validateRecommendationCache, validateMediaSnapshot, snapshotMedia, RECOMMENDATION_CACHE_TTL } = require("../src/lib/recommendations/cache.ts");
const { consolidateActivityDocuments, mapWithConcurrency, loadRecommendationActivity } = require("../src/lib/recommendations/activity.ts");
const { createRecommendationService, recommendationSignature } = require("../src/lib/recommendations/server.ts");
const { validateAiReranking, rerankRecommendationsWithAi } = require("../src/lib/recommendations/ai.ts");
const { buildPreferenceProfile } = require("../src/lib/recommendations/preferences.ts");
const { normalizeRecommendationPreferences } = require("../src/lib/recommendations/client.ts");
const { getCandidateId } = require("../src/lib/recommendations/model.ts");

const now = Date.parse("2026-10-07T09:00:00.000Z");
const config = { projectId: "studio-9388897099-862fb", apiKey: "public-key", authOrigin: "https://identitytoolkit.googleapis.com", firestoreOrigin: "https://firestore.googleapis.com", emulator: false };
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicKey = keys.publicKey.export({ type: "spki", format: "pem" });
const claims = { sub: "alice", aud: config.projectId, iss: "https://securetoken.google.com/" + config.projectId, iat: now / 1000 - 60, auth_time: now / 1000 - 120, exp: now / 1000 + 3600 };
function token(overrides = {}, header = { alg: "RS256", kid: "key-one" }, privateKey = keys.privateKey) {
  const message = [header, { ...claims, ...overrides }].map((value) => Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
  return message + "." + (header.alg === "none" ? "" : sign("RSA-SHA256", Buffer.from(message), privateKey).toString("base64url"));
}
function certificateResponse(maxAge = 3600) { return Response.json({ "key-one": publicKey }, { headers: { "cache-control": "public, max-age=" + maxAge } }); }

test("Firebase tokens require a valid RS256 signature and this project's audience/issuer/time claims", async () => {
  let calls = 0;
  const verify = createTokenVerifier(config, async () => { calls++; return certificateResponse(); }, () => now);
  const valid = token();
  assert.deepEqual(await verify("Bearer " + valid), { uid: "alice", token: valid });
  await verify("Bearer " + valid);
  assert.equal(calls, 1);
  for (const invalid of [
    token({ aud: "another-project" }), token({ iss: "https://securetoken.google.com/another-project" }),
    token({ exp: now / 1000 }), token({ iat: now / 1000 + 1 }), token({ auth_time: now / 1000 + 1 }),
    token({ sub: "" }), token({ sub: "users/bob" }), token({ iat: undefined }), token({}, { alg: "none" }),
    token({}, { alg: "RS256", kid: "unknown-key" }), token({ sub: "bob" }, undefined, generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey),
  ]) await assert.rejects(verify("Bearer " + invalid), (error) => error.status === 401);
  await assert.rejects(verify(null), (error) => error.status === 401);
});

test("public certificate cache follows Google's max-age and expired tokens are never accepted from memo", async () => {
  let clock = now, calls = 0;
  const verify = createTokenVerifier(config, async () => { calls++; return certificateResponse(1); }, () => clock);
  await verify("Bearer " + token({ exp: now / 1000 + 2 }));
  clock += 2100;
  await assert.rejects(verify("Bearer " + token({ exp: now / 1000 + 2 })), (error) => error.status === 401);
  await verify("Bearer " + token({ sub: "bob" }));
  assert.equal(calls, 2);
});

test("unsigned demo tokens work only in the explicit local Auth emulator configuration", async () => {
  const demo = { ...config, projectId: "demo-yml", authOrigin: "http://127.0.0.1:9099/identitytoolkit.googleapis.com", emulator: true };
  const unsigned = token({ aud: "demo-yml", iss: "https://securetoken.google.com/demo-yml" }, { alg: "none" });
  const verifier = createTokenVerifier(demo, async () => Response.json({ users: [{ localId: "alice" }] }), () => now);
  assert.equal((await verifier("Bearer " + unsigned)).uid, "alice");
  const production = createTokenVerifier({ ...demo, emulator: false }, async () => certificateResponse(), () => now);
  await assert.rejects(production("Bearer " + unsigned), (error) => error.status === 401);
  const disabled = createTokenVerifier(demo, async () => Response.json({ users: [{ localId: "alice", disabled: true }] }), () => now);
  await assert.rejects(disabled("Bearer " + unsigned), (error) => error.status === 401);
});

test("private preferences accept supported genres and feedback only, with safe empty defaults", () => {
  assert.deepEqual(normalizeRecommendationPreferences(null), { interests: {}, onboardingComplete: false, dismissedIds: [], aiEnabled: false });
  const prefs = normalizeRecommendationPreferences({ interests: { anime: ["Drama", "Psychological", "Drama"], movie: "Horror", extra: ["Bad"] }, dismissedIds: ["tmdb:tv:1429", "alice@example.test", "tmdb:tv:1429"], aiEnabled: "yes", onboardingComplete: true });
  assert.deepEqual(prefs, { interests: { anime: ["Drama"] }, dismissedIds: ["tmdb:tv:1429"], aiEnabled: false, onboardingComplete: true });
});

test("preference writes discard legacy fields and invalid values before strict Firestore rules", () => {
  const prefs = normalizeRecommendationPreferences({
    interests: { movie: ["Drama", "Made up", "Drama"], music: ["Rock"] },
    dismissedIds: ["tmdb:movie:123", "alice@example.test", "tmdb:movie:123"],
    onboardingComplete: true,
    aiEnabled: true,
    legacyField: "remove me",
  });
  assert.deepEqual(prefs, {
    interests: { movie: ["Drama"] },
    dismissedIds: ["tmdb:movie:123"],
    onboardingComplete: true,
    aiEnabled: true,
  });
  assert.equal("legacyField" in prefs, false);
});

test("activity consolidation deduplicates legacy TV/anime identities and retains the newest negative normalized rating", () => {
  const list = { documentId: "legacy", mediaItemId: "1429", mediaType: "tv", status: "completed", favorite: true, rating: 5, updatedAt: "2026-10-01T10:00:00Z" };
  const rating = { documentId: "anime_1429", mediaId: "1429", mediaType: "anime", rating: 2, ratingVersion: 2, updatedAt: "2026-10-07T10:00:00Z" };
  const review = { documentId: "review", mediaId: "1429", mediaType: "anime", updatedAt: "2026-10-07T11:00:00Z", content: "Private text is not retained" };
  const likedPost = { documentId: "post", taggedMedia: [{ id: "1429", type: "anime", title: "Attack on Titan" }], content: "Post text is not retained" };
  const result = consolidateActivityDocuments([list], [rating], [review], [likedPost]);
  assert.equal(result.length, 1);
  assert.equal(result[0].rating10, 2);
  assert.equal(result[0].status, "completed");
  assert.equal(result[0].favorite, true);
  assert.equal(result[0].reviewed, true);
  assert.equal(result[0].likedContent, true);
  assert.equal(result[0].media.type, "anime");
  assert.equal(getCandidateId(result[0].media), "tmdb:tv:1429");
  assert.equal(JSON.stringify(result).includes("Private text"), false);
});

test("legacy activity without updatedAt retains ratings, status and exclusions without inventing a creation date", () => {
  const activities = consolidateActivityDocuments([
    { documentId: "old-movie", mediaItemId: "550", mediaType: "movie", status: "watched", rating: 4 },
    { documentId: "old-game", mediaItemId: "3498", mediaType: "game", status: "dropped" },
  ], [], [], []);
  assert.equal(activities.length, 2); assert.equal(activities[0].rating10, 8);
  const profile = buildPreferenceProfile(activities);
  assert.ok(profile.excludedIds.includes("tmdb:movie:550"));
  assert.ok(profile.excludedIds.includes("rawg:game:3498"));
  assert.equal(JSON.stringify(activities).includes("updatedAt"), false);
});

test("recommendations retain private rating signals when optional reads and provider metadata fail", async () => {
  const rating = {
    documentId: "movie_550",
    mediaId: "550",
    mediaType: "movie",
    title: "Saved movie",
    genres: ["Drama"],
    rating: 8,
    ratingVersion: 2,
  };
  const store = {
    query: async (_parent, collectionId) => {
      if (collectionId === "ratings") return [rating];
      if (["reviews", "likes"].includes(collectionId))
        throw new Error("Collection unavailable");
      return [];
    },
    readLikedPosts: async () => { throw new Error("Posts unavailable"); },
  };
  const activity = await loadRecommendationActivity(
    "fallback-user",
    store,
    true,
    async () => { throw new Error("Metadata provider unavailable"); },
  );
  assert.equal(activity.activities.length, 1);
  assert.equal(activity.activities[0].rating10, 8);
  assert.equal(activity.activities[0].media.title, "Saved movie");
});

test("metadata resolution caps concurrency and preserves input order", async () => {
  let running = 0, maximum = 0;
  const result = await mapWithConcurrency(Array.from({ length: 20 }, (_, index) => index), 4, async (value) => {
    running++; maximum = Math.max(maximum, running);
    await new Promise((resolve) => setTimeout(resolve, 1)); running--;
    return value * 2;
  });
  assert.equal(maximum, 4);
  assert.deepEqual(result, Array.from({ length: 20 }, (_, index) => index * 2));
});

test("bounded memo deduplicates work, expires entries, evicts old users and retries failures", async () => {
  let clock = 0, created = 0;
  const memo = new RecommendationMemo(2, () => clock);
  const create = async () => { created++; await Promise.resolve(); return "one"; };
  assert.deepEqual(await Promise.all([memo.getOrCreate("alice", 10, create), memo.getOrCreate("alice", 10, create)]), ["one", "one"]);
  assert.equal(created, 1);
  memo.set("bob", "two", 10); memo.set("cara", "three", 10);
  assert.equal(memo.get("alice"), undefined);
  clock = 10; assert.equal(memo.get("cara"), undefined);
  await assert.rejects(memo.getOrCreate("error", 10, async () => { throw new Error("offline"); }));
  assert.equal(await memo.getOrCreate("error", 10, create), "one");
});

const cache = { signature: "signature", generatedAt: new Date(now).toISOString(), engine: "deterministic", modes: { movie: "popular" }, items: [{ candidateId: "tmdb:movie:1", score: 8, reason: "Popular on its media provider." }] };
test("persistent cache rejects stale, malformed, duplicate and invented provider metadata", () => {
  assert.ok(validateRecommendationCache(cache, "signature", now));
  for (const malformed of [
    { ...cache, signature: "wrong" }, { ...cache, generatedAt: new Date(now - RECOMMENDATION_CACHE_TTL).toISOString() },
    { ...cache, modes: { anime: "pretend-personalized" } }, { ...cache, title: "Invented" },
    { ...cache, items: [cache.items[0], cache.items[0]] }, { ...cache, items: [{ ...cache.items[0], title: "Injected" }] },
    { ...cache, items: [{ ...cache.items[0], score: Infinity }] }, { ...cache, items: [{ ...cache.items[0], candidateId: "fake:movie:1" }] },
  ]) assert.equal(validateRecommendationCache(malformed, "signature", now), null);
});

function candidate(type, id) {
  const source = type === "game" ? "rawg" : "tmdb", sourceMediaType = type === "anime" ? "tv" : type;
  const media = { id: String(id), type, source, sourceMediaType, sourceId: String(id), title: `${type} ${id}`, genres: type === "game" ? ["RPG"] : ["Drama"], imageUrl: "https://example.test/poster.jpg", description: "", year: 2025, externalRating: 8, externalRatingCount: 100, popularity: 200 };
  return { ...media, candidateId: getCandidateId(media) };
}
function serviceFixture(overrides = {}) {
  let prefs = {}, reads = 0, candidateCalls = 0, aiCalls = 0;
  const writes = [], activityRefresh = [], tokens = [];
  const service = createRecommendationService({
    now: () => now,
    store: (token) => { tokens.push(token); return { get: async (path) => { if (path.endsWith("/recommendations")) { reads++; return prefs; } return null; }, setPrivate: async (uid, id, data) => { writes.push({ uid, id, data }); } }; },
    activity: async (uid, store, refresh) => { activityRefresh.push(refresh); return { activities: [], signature: "empty" }; },
    candidates: async (type) => { candidateCalls++; return Array.from({ length: 15 }, (_, index) => candidate(type, (type === "anime" ? 100 : type === "tv" ? 200 : 0) + index + 1)); },
    rerank: async (items) => { aiCalls++; return { items: [...items].reverse(), usedAi: true }; },
    ...overrides,
  });
  return { service, setPrefs: (next) => { prefs = next; }, get reads() { return reads; }, get candidateCalls() { return candidateCalls; }, get aiCalls() { return aiCalls; }, writes, activityRefresh, tokens };
}

test("service builds real-candidate category rankings, stores display snapshots, and reads changed dismissals immediately without another AI call", async () => {
  const f = serviceFixture(); f.setPrefs({ aiEnabled: true });
  const first = await f.service("alice", "alice-token");
  assert.equal(first.categories.length, 4); assert.equal(first.engine, "ai");
  assert.ok(first.categories.every((category) => category.items.length === 8));
  assert.equal(f.writes.length, 1); assert.ok(f.writes[0].data.items.length <= 25);
  // Each saved item carries a small display snapshot, never a description.
  assert.ok(f.writes[0].data.items.every((item) => item.media && item.media.title && item.media.description === ""));
  const dismissed = first.categories[0].items[0].candidateId;
  f.setPrefs({ aiEnabled: true, dismissedIds: [dismissed] });
  const second = await f.service("alice", "new-alice-token");
  assert.equal(f.reads, 2); assert.equal(f.aiCalls, 1); assert.equal(f.candidateCalls, 4);
  assert.equal(second.categories.flatMap((category) => category.items).some((item) => item.candidateId === dismissed), false);
  assert.deepEqual(f.tokens, ["alice-token", "new-alice-token"]);
});

test("recommendations still use safe defaults when optional private preferences are unavailable", async () => {
  const fixture = serviceFixture({
    store: () => ({
      get: async () => { throw new Error("Permission denied"); },
      setPrivate: async () => {},
    }),
  });
  const result = await fixture.service("alice", "alice-token");
  assert.equal(result.preferences.aiEnabled, false);
  assert.equal(result.categories.length, 4);
});

test("configured AI failures save the deterministic fallback and retry AI after thirty minutes", async () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "server-only";
  try {
    let clock = now, rerankCalls = 0;
    const f = serviceFixture({ now: () => clock, rerank: async (items) => { rerankCalls++; return { items, usedAi: false }; } });
    f.setPrefs({ aiEnabled: true });
    const first = await f.service("alice", "a");
    assert.equal(first.categories.length, 4); assert.equal(first.engine, "deterministic");
    assert.equal(rerankCalls, 1); assert.equal(f.candidateCalls, 4); assert.equal(f.writes.length, 1);
    clock += 30 * 60 * 1000 - 1;
    await f.service("alice", "a");
    assert.equal(rerankCalls, 1); assert.equal(f.candidateCalls, 4);
    clock += 2;
    const retried = await f.service("alice", "a");
    assert.equal(retried.categories.length, 4); assert.equal(retried.engine, "deterministic");
    assert.equal(rerankCalls, 2); assert.equal(f.candidateCalls, 8); assert.equal(f.writes.length, 2);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous;
  }
});

test("private service caches are isolated by UID, refreshing activity has a per-user minute cooldown, and edited interests regenerate", async () => {
  const f = serviceFixture();
  await f.service("alice", "a", true); await f.service("alice", "a", true); await f.service("bob", "b", true);
  assert.deepEqual(f.activityRefresh, [true, false, true]);
  assert.equal(f.candidateCalls, 8);
  f.setPrefs({ interests: { movie: ["Drama"] }, onboardingComplete: true });
  const personalized = await f.service("alice", "a");
  assert.equal(f.candidateCalls, 12); assert.equal(personalized.categories[0].mode, "onboarding");
  assert.ok(f.writes.some((write) => write.uid === "alice") && f.writes.some((write) => write.uid === "bob"));
});

test("provider failure still returns usable empty preferences and does not retry on every render", async () => {
  let calls = 0;
  const f = serviceFixture({ candidates: async () => { calls++; throw new Error("Provider offline"); } });
  const result = await f.service("alice", "a");
  assert.deepEqual(result.categories, []); assert.equal(result.preferences.onboardingComplete, false);
  await f.service("alice", "a"); assert.equal(calls, 4); assert.equal(f.writes.length, 0);
});

test("persistent recommendation metadata is rehydrated from providers and never trusted from Firestore", async () => {
  const prefs = normalizeRecommendationPreferences(null);
  const signature = recommendationSignature("empty", prefs);
  let pools = 0, detailCalls = 0;
  const saved = { ...cache, signature, items: [1, 2, 3, 4, 5, 6].map((id) => ({ ...cache.items[0], candidateId: "tmdb:movie:" + id })) };
  const service = createRecommendationService({
    now: () => now, store: () => ({ get: async (path) => path.endsWith("/recommendationCache") ? saved : null, setPrivate: async () => {} }),
    activity: async () => ({ activities: [], signature: "empty" }), candidates: async () => { pools++; return []; },
    details: async (type, id) => { detailCalls++; return { ...candidate(type, Number(id)), title: "Trusted provider title" }; },
  });
  const restored = await service("alice", "a");
  assert.equal(pools, 0); assert.equal(detailCalls, 6);
  assert.equal(restored.categories[0].items[0].media.title, "Trusted provider title");
});

test("failed saved metadata recovery regenerates available provider candidates instead of caching an empty ranking", async () => {
  const prefs = normalizeRecommendationPreferences(null);
  const signature = recommendationSignature("empty", prefs);
  for (const failedId of ["1", "all"]) {
    let pools = 0;
    const saved = { ...cache, signature, items: [1, 2].map((id) => ({ ...cache.items[0], candidateId: "tmdb:movie:" + id })) };
    const service = createRecommendationService({
      now: () => now,
      store: () => ({ get: async (path) => path.endsWith("/recommendationCache") ? saved : null, setPrivate: async () => {} }),
      activity: async () => ({ activities: [], signature: "empty" }),
      candidates: async (type) => { pools++; return [candidate(type, type === "anime" ? 102 : type === "tv" ? 202 : 2)]; },
      details: async (type, id) => failedId === "all" || id === failedId ? null : candidate(type, Number(id)),
    });
    const recovered = await service("alice", "a");
    assert.equal(pools, 4);
    assert.equal(recovered.categories.length, 4);
    await service("alice", "a");
    assert.equal(pools, 4);
  }
});

const shortlist = [1, 2, 3].map((id) => ({ candidateId: "tmdb:movie:" + id, media: candidate("movie", id), score: 10 - id, reason: "Matches your interest in Drama." }));
const profile = buildPreferenceProfile([], { movie: ["Drama"] });
const validAi = { recommendations: shortlist.map((item, index) => ({ candidateId: item.candidateId, score: index / 2 })) };
test("strict AI schema accepts only an exact permutation of supplied IDs with bounded scores", () => {
  const valid = validateAiReranking(validAi, shortlist);
  assert.deepEqual(valid.map((item) => item.candidateId), ["tmdb:movie:3", "tmdb:movie:2", "tmdb:movie:1"]);
  assert.equal(valid[0], shortlist[2]);
  for (const bad of [
    { recommendations: [] }, { ...validAi, title: "Invented movie" },
    { recommendations: validAi.recommendations.slice(1) },
    { recommendations: [{ ...validAi.recommendations[0], candidateId: "tmdb:movie:999" }, ...validAi.recommendations.slice(1)] },
    { recommendations: [validAi.recommendations[0], validAi.recommendations[0], validAi.recommendations[2]] },
    { recommendations: validAi.recommendations.map((item) => ({ ...item, title: "Untrusted" })) },
    { recommendations: validAi.recommendations.map((item) => ({ ...item, score: 1.1 })) },
    { recommendations: validAi.recommendations.map((item) => ({ candidateId: item.candidateId })) },
  ]) assert.equal(validateAiReranking(bad, shortlist), null);
});

function aiOutput(value) { return { type: "message", content: [{ type: "output_text", text: typeof value === "string" ? value : JSON.stringify(value) }] }; }
function aiResponse(value) { return Response.json({ status: "completed", output: [aiOutput(value)] }); }
test("AI reranker transmits only compact genre preferences and supplied public candidates, retains deterministic reasons, and uses structured output", async () => {
  let sent;
  const result = await rerankRecommendationsWithAi(shortlist, profile, { apiKey: "test-server-secret", fetcher: async (url, options) => { sent = { url, options, body: JSON.parse(options.body) }; return aiResponse(validAi); } });
  assert.equal(result.usedAi, true); assert.equal(result.items[0].reason, shortlist[2].reason);
  assert.equal(sent.url, "https://api.openai.com/v1/responses");
  assert.equal(sent.options.method, "POST");
  assert.equal(sent.options.headers.Authorization, "Bearer test-server-secret");
  assert.equal(sent.options.headers["Content-Type"], "application/json");
  assert.equal(sent.url.includes("test-server-secret"), false);
  assert.equal(sent.options.cache, "no-store");
  assert.deepEqual(Object.keys(sent.body), ["model", "instructions", "input", "text", "temperature", "max_output_tokens", "store"]);
  assert.equal(sent.body.model, "gpt-4.1-mini");
  assert.equal(typeof sent.body.instructions, "string");
  assert.ok(sent.body.instructions.length > 0);
  assert.equal(sent.body.temperature, 0);
  assert.equal(sent.body.max_output_tokens, 2048);
  assert.equal(sent.body.store, false);
  const payload = JSON.parse(sent.body.input);
  assert.deepEqual(Object.keys(payload), ["preferences", "candidates"]);
  assert.deepEqual(payload.preferences, Object.fromEntries(Object.entries(profile.categories).map(([type, category]) => [type, { genres: category.genreWeights, mode: category.mode }])));
  assert.deepEqual(payload.candidates, shortlist.map((item) => ({ candidateId: item.candidateId, type: item.media.type, title: item.media.title, genres: item.media.genres, ymlScore: item.score, externalRating: item.media.externalRating, externalRatingCount: item.media.externalRatingCount, year: item.media.year })));
  assert.equal(sent.body.input.includes("test-server-secret"), false);
  assert.equal(sent.body.input.includes("poster.jpg"), false);
  const format = sent.body.text.format;
  assert.equal(format.type, "json_schema");
  assert.equal(format.name, "yml_recommendation_ranking");
  assert.equal(format.strict, true);
  assert.equal(format.schema.additionalProperties, false);
  assert.deepEqual(format.schema.required, ["recommendations"]);
  const recommendations = format.schema.properties.recommendations;
  assert.equal(recommendations.minItems, shortlist.length);
  assert.equal(recommendations.maxItems, shortlist.length);
  assert.equal(recommendations.items.additionalProperties, false);
  assert.deepEqual(recommendations.items.required, ["candidateId", "score"]);
  assert.deepEqual(recommendations.items.properties.candidateId.enum, shortlist.map((item) => item.candidateId));
  assert.deepEqual(recommendations.items.properties.score, { type: "number", minimum: 0, maximum: 1 });
});

test("AI timeout, exception, rate limit, malformed JSON, unknown ID and empty output all return the deterministic fallback", async () => {
  const fetchers = [
    async () => { throw new DOMException("Timed out", "TimeoutError"); },
    async () => { throw new Error("Offline"); },
    async () => new Response("Quota exceeded", { status: 429 }),
    async () => aiResponse("{broken"), async () => aiResponse({ recommendations: [] }),
    async () => aiResponse({ recommendations: validAi.recommendations.map((item) => ({ ...item, candidateId: "tmdb:movie:999" })) }),
    async () => Response.json({ status: "completed", output: [] }),
  ];
  for (const fetcher of fetchers) {
    const result = await rerankRecommendationsWithAi(shortlist, profile, { apiKey: "server-only", fetcher });
    assert.equal(result.usedAi, false); assert.equal(result.items, shortlist);
  }
});

test("AI incomplete responses preserve deterministic ranking even when they contain valid JSON", async () => {
  const result = await rerankRecommendationsWithAi(shortlist, profile, { apiKey: "server-only", fetcher: async () => Response.json({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [aiOutput(validAi)] }) });
  assert.equal(result.usedAi, false); assert.equal(result.items, shortlist);
});

test("AI refusals preserve deterministic ranking even when valid output text is also present", async () => {
  const output = aiOutput(validAi);
  output.content.push({ type: "refusal", refusal: "Unable to rerank these candidates." });
  const result = await rerankRecommendationsWithAi(shortlist, profile, { apiKey: "server-only", fetcher: async () => Response.json({ status: "completed", output: [output] }) });
  assert.equal(result.usedAi, false); assert.equal(result.items, shortlist);
});

test("AI unexpected tool output preserves deterministic ranking even alongside a valid message", async () => {
  for (const output of [
    [{ type: "function_call", name: "rank_candidates", arguments: JSON.stringify(validAi) }],
    [aiOutput(validAi), { type: "function_call", name: "rank_candidates", arguments: JSON.stringify(validAi) }],
  ]) {
    const result = await rerankRecommendationsWithAi(shortlist, profile, { apiKey: "server-only", fetcher: async () => Response.json({ status: "completed", output }) });
    assert.equal(result.usedAi, false); assert.equal(result.items, shortlist);
  }
});

test("AI reranker without credentials skips the request and preserves deterministic ranking", async () => {
  let calls = 0;
  const result = await rerankRecommendationsWithAi(shortlist, profile, { apiKey: "", fetcher: async () => { calls++; return aiResponse(validAi); } });
  assert.equal(calls, 0); assert.equal(result.usedAi, false); assert.equal(result.items, shortlist);
});

test("live local Auth/Firestore REST enforces private preferences and cache ownership", { skip: process.env.RECOMMENDATION_EMULATOR_TESTS !== "true" }, async () => {
  const previous = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS;
  process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS = "true";
  const { UserActivityFirestore, encodeFirestoreValue } = require("../src/lib/recommendations/server-firestore.ts");
  const { getFirebaseServerConfig } = require("../src/lib/recommendations/server-auth.ts");
  const localConfig = getFirebaseServerConfig();
  const authBase = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1";
  const firestoreBase = "http://127.0.0.1:8080/v1/projects/demo-yml/databases/(default)/documents";
  const accounts = [];
  try {
    for (const label of ["owner", "other"]) {
      const response = await fetch(authBase + "/accounts:signUp?key=public-key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `recommendation-${label}-${Date.now()}@example.test`, password: "YmlTest123!", returnSecureToken: true }) });
      assert.equal(response.status, 200); accounts.push(await response.json());
    }
    const [owner, other] = accounts;
    const verify = createTokenVerifier(localConfig);
    assert.equal((await verify("Bearer " + owner.idToken)).uid, owner.localId);
    const store = new UserActivityFirestore(owner.idToken);
    const prefsPath = "users/" + owner.localId + "/private/recommendations";
    const document = "projects/demo-yml/databases/(default)/documents/" + prefsPath;
    const preferenceData = { interests: { movie: ["Drama"] }, onboardingComplete: true, dismissedIds: [], aiEnabled: false };
    const commit = await fetch(firestoreBase + ":commit", { method: "POST", headers: { Authorization: "Bearer " + owner.idToken, "Content-Type": "application/json" }, body: JSON.stringify({ writes: [{ update: { name: document, fields: Object.fromEntries(Object.entries(preferenceData).map(([key, value]) => [key, encodeFirestoreValue(value)])) }, updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }] }] }) });
    assert.equal(commit.status, 200, await commit.text());
    assert.deepEqual((await store.get(prefsPath)).interests, { movie: ["Drama"] });
    const cacheData = { ...cache, generatedAt: new Date().toISOString() };
    await store.setPrivate(owner.localId, "recommendationCache", cacheData);
    assert.deepEqual((await store.get("users/" + owner.localId + "/private/recommendationCache")).items, cacheData.items);
    await assert.rejects(new UserActivityFirestore(other.idToken).get(prefsPath));
    await assert.rejects(new UserActivityFirestore(other.idToken).setPrivate(owner.localId, "recommendationCache", cacheData));
    const guest = await fetch(firestoreBase + "/" + prefsPath); assert.equal(guest.status, 403);
    const lists = await store.query("users/" + owner.localId, "mediaLists", 10, { orderBy: "updatedAt" }); assert.deepEqual(lists, []);
  } finally {
    for (const account of accounts) {
      for (const doc of ["recommendations", "recommendationCache"]) await fetch(firestoreBase + "/users/" + account.localId + "/private/" + doc, { method: "DELETE", headers: { Authorization: "Bearer " + account.idToken } });
      await fetch(authBase + "/accounts:delete?key=public-key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: account.idToken }) });
    }
    if (previous === undefined) delete process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS; else process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS = previous;
  }
});


function geminiResponse(value, overrides = {}) {
  return Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: JSON.stringify(value) }] } }], ...overrides });
}

test("Gemini sends only bounded public candidates and genre weights with its key in a header", async () => {
  let sent;
  const result = await rerankRecommendationsWithAi(shortlist, profile, { provider: "gemini", apiKey: "server-only", fetcher: async (url, options) => {
    sent = { url, options, body: JSON.parse(options.body) };
    return geminiResponse(validAi, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(validAi), thoughtSignature: "opaque-provider-metadata" }] } }] });
  } });
  assert.equal(result.usedAi, true);
  assert.equal(result.items[0], shortlist[2]);
  assert.equal(sent.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent");
  assert.equal(sent.options.headers["x-goog-api-key"], "server-only");
  assert.equal(sent.options.headers.Authorization, undefined);
  assert.equal(sent.url.includes("server-only"), false);
  assert.equal(sent.options.cache, "no-store");
  const payload = JSON.parse(sent.body.contents[0].parts[0].text);
  assert.deepEqual(Object.keys(payload), ["preferences", "candidates"]);
  assert.deepEqual(payload.preferences.movie, { genres: profile.categories.movie.genreWeights, mode: profile.categories.movie.mode });
  assert.deepEqual(payload.candidates.map(item => item.candidateId), shortlist.map(item => item.candidateId));
  assert.equal(JSON.stringify(payload).includes("server-only"), false);
  assert.equal(JSON.stringify(payload).includes("poster.jpg"), false);
  assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
  assert.equal(sent.body.generationConfig.maxOutputTokens, 2048);
  assert.equal(sent.body.generationConfig.thinkingConfig.thinkingLevel, "minimal");
  const schema = sent.body.generationConfig.responseJsonSchema;
  assert.deepEqual(schema.properties.recommendations.items.properties.candidateId.enum, shortlist.map(item => item.candidateId));
  assert.equal(schema.properties.recommendations.minItems, shortlist.length);
  assert.equal(schema.additionalProperties, false);
});

test("Gemini blocked, incomplete, tool, malformed and unknown-ID responses preserve trusted recommendations", async () => {
  const candidate = { finishReason: "STOP", content: { parts: [{ text: JSON.stringify(validAi) }] } };
  const responses = [
    () => geminiResponse(validAi, { promptFeedback: { blockReason: "SAFETY" } }),
    () => geminiResponse(validAi, { candidates: [{ ...candidate, finishReason: "MAX_TOKENS" }] }),
    () => geminiResponse(validAi, { candidates: [{ ...candidate, content: { parts: [...candidate.content.parts, { functionCall: {} }] } }] }),
    () => geminiResponse(validAi, { candidates: [{ ...candidate, content: { parts: [{ text: JSON.stringify(validAi), thought: true }] } }] }),
    () => geminiResponse(validAi, { candidates: [{ ...candidate, content: { parts: [{ text: "{broken" }] } }] }),
    () => geminiResponse({ recommendations: validAi.recommendations.map(item => ({ ...item, candidateId: "tmdb:movie:999" })) }),
    () => geminiResponse(validAi, { candidates: [] }),
    () => geminiResponse(validAi, { candidates: [candidate, candidate] }),
    () => new Response("Quota exceeded", { status: 429 }),
    () => { throw new DOMException("Timed out", "TimeoutError"); },
  ];
  for (const respond of responses) {
    const result = await rerankRecommendationsWithAi(shortlist, profile, { provider: "gemini", apiKey: "server-only", fetcher: async () => respond() });
    assert.equal(result.usedAi, false);
    assert.equal(result.items, shortlist);
  }
});

test("AI provider and model changes invalidate ranking caches without exposing credentials", () => {
  const { getAiConfiguration } = require("../src/lib/recommendations/ai.ts");
  const names = ["RECOMMENDATION_AI_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL", "OPENAI_API_KEY", "OPENAI_MODEL"];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    for (const name of names) delete process.env[name];
    assert.equal(getAiConfiguration().provider, "openai");
    const preferences = normalizeRecommendationPreferences({ aiEnabled: true });
    const empty = recommendationSignature("activity", preferences);
    process.env.GEMINI_API_KEY = "private-gemini-key";
    assert.equal(getAiConfiguration().provider, "gemini");
    const gemini = recommendationSignature("activity", preferences);
    assert.notEqual(gemini, empty);
    process.env.GEMINI_API_KEY = "rotated-private-key";
    assert.equal(recommendationSignature("activity", preferences), gemini);
    process.env.GEMINI_MODEL = "gemini-custom-model";
    assert.notEqual(recommendationSignature("activity", preferences), gemini);
    process.env.RECOMMENDATION_AI_PROVIDER = "openai";
    assert.equal(getAiConfiguration().provider, "openai");
    process.env.RECOMMENDATION_AI_PROVIDER = "unknown";
    assert.equal(getAiConfiguration(), null);
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name];
    }
  }
});

test("configured Gemini failures are retried after thirty minutes while the fallback stays saved", async () => {
  const previousKey = process.env.GEMINI_API_KEY, previousProvider = process.env.RECOMMENDATION_AI_PROVIDER;
  process.env.GEMINI_API_KEY = "server-only";
  process.env.RECOMMENDATION_AI_PROVIDER = "gemini";
  try {
    let clock = now, calls = 0;
    const fixture = serviceFixture({ now: () => clock, rerank: async items => { calls++; return { items, usedAi: false }; } });
    fixture.setPrefs({ aiEnabled: true });
    await fixture.service("alice", "a");
    assert.equal(fixture.writes.length, 1);
    clock += 30 * 60 * 1000 - 1;
    await fixture.service("alice", "a");
    assert.equal(calls, 1);
    clock += 2;
    await fixture.service("alice", "a");
    assert.equal(calls, 2);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previousKey;
    if (previousProvider === undefined) delete process.env.RECOMMENDATION_AI_PROVIDER; else process.env.RECOMMENDATION_AI_PROVIDER = previousProvider;
  }
});

test("saved snapshots are used without provider calls; untrusted artwork is re-fetched", async () => {
  const trusted = { ...candidate("movie", 7), imageUrl: "https://image.tmdb.org/t/p/w500/poster.jpg" };
  const id = trusted.candidateId;
  const stored = (media) => ({ signature: "x", generatedAt: new Date(now).toISOString(), engine: "deterministic",
    modes: { movie: "popular" }, items: [{ candidateId: id, score: 1, reason: "Popular on its media provider.", media }] });
  const valid = validateRecommendationCache(stored(snapshotMedia(trusted)), "x", now);
  assert.ok(validateMediaSnapshot(valid.items[0].media, id), "TMDB artwork is trusted");
  assert.equal(validateMediaSnapshot({ ...snapshotMedia(trusted), imageUrl: "https://evil.test/x.jpg" }, id), null);
  assert.equal(validateMediaSnapshot({ ...snapshotMedia(trusted), imageUrl: "javascript:alert(1)" }, id), null);
  assert.equal(validateMediaSnapshot(snapshotMedia(trusted), "tmdb:movie:999"), null, "identity must match the ID");
  assert.equal(validateMediaSnapshot({ ...snapshotMedia(trusted), title: "" }, id), null);
});
