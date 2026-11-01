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
  normalizeRating,
  getUserRatingScale,
  convertRatingForDisplay,
  formatRating,
  averageNormalizedRatings,
} = require("../src/lib/ratings.ts");

test("legacy stars and new scores share one canonical rating without mutating stored history", () => {
  for (const stars of [1, 2, 3, 4, 5]) {
    const original = { rating: stars, title: "An older title" };
    assert.equal(normalizeRating(original), stars * 2);
    assert.deepEqual(original, { rating: stars, title: "An older title" });
    assert.equal(normalizeRating({ rating: stars, ratingVersion: 1 }), stars * 2);
    assert.equal(normalizeRating({ rating: stars * 2, ratingVersion: 2 }), stars * 2);
  }
  assert.equal(normalizeRating(4), 8);
  assert.equal(normalizeRating(4, 2), 4);
});

test("switching presentation preserves odd scores and uses half stars", () => {
  const record = { rating: 7, ratingVersion: 2 };
  const canonical = normalizeRating(record);
  assert.equal(convertRatingForDisplay(canonical, "stars"), 3.5);
  assert.equal(formatRating(canonical, "stars"), "3.5 / 5");
  assert.equal(formatRating(canonical, "ten"), "7 / 10");
  assert.equal(normalizeRating(record), canonical);
  assert.equal(formatRating(1, "stars"), "0.5 / 5");
});

test("legacy Firestore rules can store every ten-point score without changing its value", () => {
  for (let score = 1; score <= 10; score++) {
    const record =
      score <= 5
        ? { rating: score, ratingVersion: 2 }
        : { rating: score / 2, ratingVersion: 1 };
    assert.ok(record.rating >= 1 && record.rating <= 5);
    assert.equal(
      normalizeRating(record),
      score,
    );
  }
});

test("community average normalizes mixed generations before presentation", () => {
  const result = averageNormalizedRatings([
    { rating: 4 },
    { rating: 9, ratingVersion: 2 },
    { rating: "invalid" },
  ]);
  assert.deepEqual(result, { average: 8.5, count: 2 });
  assert.equal(formatRating(result.average, "ten"), "8.5 / 10");
  assert.equal(convertRatingForDisplay(result.average, "stars"), 4.25);
  assert.deepEqual(averageNormalizedRatings([]), { average: null, count: 0 });
});

test("invalid values and unknown versions cannot become preference signals", () => {
  for (const value of [undefined, null, "4", NaN, Infinity, 0, -1, 6, 10])
    assert.equal(normalizeRating({ rating: value }), null);
  for (const value of [0, -1, 11, 4.5, NaN, "9"])
    assert.equal(normalizeRating({ rating: value, ratingVersion: 2 }), null);
  for (const version of [0, 3, "2", null])
    assert.equal(normalizeRating({ rating: 4, ratingVersion: version }), null);
  for (const value of [1, 7, 10])
    assert.equal(normalizeRating({ rating: value, ratingVersion: 2 }), value);
  assert.equal(getUserRatingScale(null), "stars");
  assert.equal(getUserRatingScale({}), "stars");
  assert.equal(getUserRatingScale({ ratingScale: "invalid" }), "stars");
  assert.equal(getUserRatingScale({ ratingScale: "ten" }), "ten");
});
