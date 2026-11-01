// iTunes music provider tests with a mocked network (no API calls made).
const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText,
    file,
  );
const { searchMusic, getMusicDetails, discoverMusic } = require("../src/lib/music-provider.ts");

const realFetch = global.fetch;
const requested = [];
function mockFetch(body, ok = true) {
  global.fetch = async (url) => {
    requested.push(String(url));
    return { ok, json: async () => body };
  };
}
afterEach(() => {
  global.fetch = realFetch;
  requested.length = 0;
});

const song = {
  kind: "song",
  trackId: 1440833098,
  trackName: "Hello",
  artistName: "Adele",
  collectionName: "25",
  artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Music/x/100x100bb.jpg",
  releaseDate: "2015-10-23T07:00:00Z",
  primaryGenreName: "Pop",
};

test("search maps iTunes songs to YML media items with large artwork", async () => {
  mockFetch({ resultCount: 1, results: [song] });
  const [item] = await searchMusic("adele");
  assert.match(requested[0], /^https:\/\/itunes\.apple\.com\/search\?media=music&entity=song/);
  assert.match(requested[0], /term=adele/);
  assert.equal(item.id, "itunes-1440833098");
  assert.equal(item.type, "music");
  assert.equal(item.source, "itunes");
  assert.equal(item.title, "Hello - Adele");
  assert.equal(item.year, 2015);
  assert.deepEqual(item.genres, ["Pop"]);
  assert.match(item.imageUrl, /600x600bb\.jpg$/);
});

test("results missing an ID, title or artist are dropped", async () => {
  mockFetch({ results: [song, { trackName: "No id" }, { trackId: 5, artistName: "x" }] });
  assert.equal((await searchMusic("x")).length, 1);
});

test("details use the lookup endpoint for iTunes IDs", async () => {
  mockFetch({ results: [song] });
  const item = await getMusicDetails("itunes-1440833098");
  assert.equal(requested[0], "https://itunes.apple.com/lookup?id=1440833098");
  assert.equal(item.title, "Hello - Adele");
});

test("legacy Last.fm IDs are resolved on iTunes but keep their saved ID", async () => {
  mockFetch({ results: [song] });
  const item = await getMusicDetails("Adele::Hello");
  assert.match(requested[0], /term=Adele%20Hello/);
  assert.equal(item.id, "Adele::Hello", "existing list entries still match");
  assert.equal(item.title, "Hello - Adele");
});

test("provider errors surface as a thrown error, not bad data", async () => {
  mockFetch({}, false);
  await assert.rejects(searchMusic("adele"));
});

test("popular music comes from Apple's keyless RSS feed", async () => {
  mockFetch({ feed: { results: [{ id: "1440833098", name: "Hello", artistName: "Adele",
    artworkUrl100: song.artworkUrl100, releaseDate: "2015-10-23", genres: [{ name: "Pop" }] }] } });
  const [item] = await discoverMusic();
  assert.match(requested[0], /rss\.applemarketingtools\.com/);
  assert.equal(item.id, "itunes-1440833098");
});
