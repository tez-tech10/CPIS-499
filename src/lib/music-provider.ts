/**
 * Music provider: Apple iTunes Search API.
 *
 * Why iTunes: it needs no API key (Last.fm keys were being rejected) and
 * returns songs with artwork, release date and genre.
 *  - Search:  https://itunes.apple.com/search?term=...&media=music&entity=song
 *  - Details: https://itunes.apple.com/lookup?id=<trackId>
 *  - Popular: Apple's public "most played" RSS feed (also keyless)
 * Apple allows roughly 20 search calls per minute per server, so responses
 * are cached at the CDN by /api/media.
 *
 * IDs: new titles use "itunes-<trackId>". Titles saved earlier from Last.fm
 * used "artist::track"; those are still resolved by searching iTunes.
 */
import type { MediaItem } from "./media-model";

const TIMEOUT = 10_000;

type ITunesSong = {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  kind?: string;
};

async function getJson(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error("Music provider is unavailable.");
  return response.json();
}

/** iTunes returns 100px artwork; the same URL serves larger sizes. */
function largeArtwork(url?: string) {
  return url ? url.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, "/600x600bb.$2") : "";
}

function toMediaItem(song: ITunesSong): MediaItem | null {
  if (!song.trackId || !song.trackName || !song.artistName) return null;
  const id = "itunes-" + song.trackId;
  const year = song.releaseDate ? parseInt(song.releaseDate, 10) : NaN;
  return {
    id,
    type: "music",
    source: "itunes",
    sourceMediaType: "music",
    sourceId: id,
    title: `${song.trackName} - ${song.artistName}`,
    description:
      `Song by ${song.artistName}` +
      (song.collectionName ? ` from the album “${song.collectionName}”.` : ".") +
      " Music data and artwork from Apple iTunes.",
    imageUrl: largeArtwork(song.artworkUrl100),
    year: Number.isFinite(year) ? year : undefined,
    releaseDate: song.releaseDate?.slice(0, 10),
    genres: song.primaryGenreName ? [song.primaryGenreName] : ["Music"],
  };
}

export async function searchMusic(query: string, limit = 20): Promise<MediaItem[]> {
  const data = await getJson(
    "https://itunes.apple.com/search?media=music&entity=song&limit=" +
      limit +
      "&term=" +
      encodeURIComponent(query),
  );
  return ((data?.results || []) as ITunesSong[])
    .map(toMediaItem)
    .filter((item): item is MediaItem => item !== null);
}

export async function getMusicDetails(id: string): Promise<MediaItem | null> {
  const match = /^itunes-(\d{1,15})$/.exec(id);
  if (match) {
    const data = await getJson("https://itunes.apple.com/lookup?id=" + match[1]);
    const song = (data?.results || [])[0] as ITunesSong | undefined;
    return song ? toMediaItem(song) : null;
  }
  // Legacy Last.fm ID ("artist::track"): find the same song on iTunes.
  const [artist, track] = id.includes("::")
    ? id.split("::").map((part) => decodeURIComponent(part || ""))
    : ["", id];
  const term = `${artist} ${track}`.trim();
  if (!term) return null;
  const [first] = await searchMusic(term, 1);
  // Keep the saved ID so the member's existing list entry still matches.
  return first ? { ...first, id, sourceId: id } : null;
}

/** Most-played songs from Apple's public RSS feed, for the empty Music tab. */
export async function discoverMusic(): Promise<MediaItem[]> {
  const data = await getJson(
    "https://rss.applemarketingtools.com/api/v2/us/music/most-played/20/songs.json",
  );
  return ((data?.feed?.results || []) as Record<string, any>[])
    .map((item) =>
      toMediaItem({
        trackId: Number(item.id),
        trackName: item.name,
        artistName: item.artistName,
        artworkUrl100: item.artworkUrl100,
        releaseDate: item.releaseDate,
        primaryGenreName: item.genres?.[0]?.name,
      }),
    )
    .filter((item): item is MediaItem => item !== null);
}
