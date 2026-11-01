import {
  normalizeTmdbMedia,
  getTmdbReference,
  TMDB_GENRES,
  type MediaItem,
} from "./media-model";
import type { MediaType } from "./media-model";
import { RECOMMENDATION_LIMITS } from "./recommendations/model";
export type { MediaType, MediaItem } from "./media-model";

export type SearchCategory = MediaType | "all";

export function getUserMediaDocId(media: Pick<MediaItem, "id" | "type">) {
  return `${media.type}_${media.id}`;
}

const TMDB_API_KEY = process.env.TMDB_API_KEY || "";
const RAWG_API_KEY = process.env.RAWG_API_KEY || "";
const LASTFM_API_KEY = process.env.LASTFM_API_KEY || "";

// Shared provider metadata is useful in search, details, and recommendations.
function normalizeRawgMedia(item: any): MediaItem {
  return {
    id: String(item.id), title: item.name, type: "game", source: "rawg",
    sourceMediaType: "game", sourceId: String(item.id),
    description: item.description_raw || item.description || "",
    imageUrl: item.background_image || "",
    year: item.released ? parseInt(item.released, 10) || undefined : undefined,
    releaseDate: item.released || undefined,
    genres: (item.genres || []).map((genre: any) => genre.name),
    genreIds: (item.genres || []).map((genre: any) => genre.id),
    externalRating: typeof item.rating === "number" ? item.rating * 2 : undefined,
    externalRatingCount: item.ratings_count,
    popularity: item.added,
  };
}

async function fetchJson(url: string, providerName: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });

    if (!response.ok) {
      throw new Error(`${providerName} is unavailable. Please try again.`);
    }

    return response.json();
  } catch (error) {
    throw new Error(`${providerName} is unavailable. Please try again.`);
  }
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function getLastFmImage(images: any[] | undefined) {
  const image =
    images?.find((item) => item.size === "extralarge") ||
    images?.find((item) => item["#text"]);
  return image?.["#text"] || "";
}

function createMusicId(trackName: string, artistName: string) {
  return `${encodeURIComponent(artistName)}::${encodeURIComponent(trackName)}`;
}

function parseMusicId(id: string) {
  if (id.includes("::")) {
    const [artistName, trackName] = id.split("::");
    return {
      artistName: decodeURIComponent(artistName || ""),
      trackName: decodeURIComponent(trackName || ""),
    };
  }

  const [trackName, artistName] = id.split("-");
  return { trackName: trackName || "", artistName: artistName || "" };
}

export const searchMedia = async (
  query: string,
  category: SearchCategory = "all",
): Promise<MediaItem[]> => {
  if (!query.trim()) return discoverMedia(category);
  if (category === "all") {
    const results = await Promise.allSettled([
      searchTmdb(query),
      searchMedia(query, "game"),
      searchMedia(query, "music"),
    ]);
    const available = results.flatMap((result) =>
      result.status === "fulfilled" ? result.value : [],
    );
    if (
      !available.length &&
      results.some((result) => result.status === "rejected")
    )
      throw new Error("Media search is unavailable.");
    return available;
  }
  if (
    (["movie", "tv", "anime"].includes(category) && !TMDB_API_KEY) ||
    (category === "game" && !RAWG_API_KEY) ||
    (category === "music" && !LASTFM_API_KEY)
  )
    throw new Error("Media provider is not configured.");

  try {
    const [tmdbData, rawgData, lastfmData] = await Promise.all([
      TMDB_API_KEY &&
      (category === "movie" || category === "tv" || category === "anime")
        ? fetchJson(
            `https://api.themoviedb.org/3/search/multi?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}`,
            "TMDB",
          )
        : null,
      RAWG_API_KEY && category === "game"
        ? fetchJson(
            `https://api.rawg.io/api/games?key=${RAWG_API_KEY}&search=${encodeURIComponent(query)}&page_size=5`,
            "RAWG",
          )
        : null,
      LASTFM_API_KEY && category === "music"
        ? fetchJson(
            `https://ws.audioscrobbler.com/2.0/?method=track.search&track=${encodeURIComponent(query)}&api_key=${LASTFM_API_KEY}&format=json&limit=10`,
            "Last.fm",
          )
        : null,
    ]);

    if (lastfmData?.error) throw new Error("Music search is unavailable.");
    const tmdbResults: MediaItem[] = (tmdbData?.results || [])
      .filter(
        (item: any) => item.media_type === "movie" || item.media_type === "tv",
      )
      .map((item: any) => normalizeTmdbMedia(item))
      .filter((item: MediaItem) => item.type === category);

    const rawgResults: MediaItem[] = (rawgData?.results || []).map(normalizeRawgMedia);

    const lastfmResults: MediaItem[] = asArray<any>(
      lastfmData?.results?.trackmatches?.track,
    ).map((item) => ({
      id: createMusicId(item.name, item.artist),
      title: `${item.name} - ${item.artist}`,
      type: "music",
      source: "lastfm",
      sourceMediaType: "music",
      sourceId: createMusicId(
        item.name,
        typeof item.artist === "string" ? item.artist : item.artist?.name || "",
      ),
      description: `Artist: ${item.artist}`,
      imageUrl: getLastFmImage(item.image),
      year: undefined,
      genres: ["Music"],
    }));

    if (category === "music") return lastfmResults.slice(0, 20);
    if (category === "game") return rawgResults.slice(0, 20);
    if (category === "movie" || category === "tv" || category === "anime")
      return tmdbResults.slice(0, 20);

    return [
      ...tmdbResults.slice(0, 10),
      ...rawgResults.slice(0, 5),
      ...lastfmResults.slice(0, 5),
    ];
  } catch (error) {
    throw new Error("Media search is unavailable. Please try again.");
  }
};

export const getMediaDetails = async (
  type: string,
  id: string,
): Promise<MediaItem | null> => {
  try {
    if (type === "movie" || type === "tv" || type === "anime") {
      const { sourceMediaType, sourceId } = getTmdbReference(type, id);
      if (!TMDB_API_KEY) return null;
      const res = await fetch(
        "https://api.themoviedb.org/3/" +
          sourceMediaType +
          "/" +
          encodeURIComponent(sourceId) +
          "?api_key=" +
          TMDB_API_KEY,
        { signal: AbortSignal.timeout(12000), next: { revalidate: 86400 } },
      );
      if (!res.ok) throw new Error("Media provider is unavailable.");
      return normalizeTmdbMedia(await res.json(), sourceMediaType);
    }

    if (type === "game") {
      if (!RAWG_API_KEY) return null;
      const res = await fetch(
        `https://api.rawg.io/api/games/${encodeURIComponent(id)}?key=${RAWG_API_KEY}`,
        { signal: AbortSignal.timeout(12000) },
      );
      if (!res.ok) throw new Error("Media provider is unavailable.");
      const item = await res.json();
      return normalizeRawgMedia(item);
    }

    if (type === "music") {
      if (!LASTFM_API_KEY) return null;
      const { trackName, artistName } = parseMusicId(id);
      const data = await fetchJson(
        `https://ws.audioscrobbler.com/2.0/?method=track.getInfo&api_key=${LASTFM_API_KEY}&artist=${encodeURIComponent(artistName)}&track=${encodeURIComponent(trackName)}&format=json`,
        "Last.fm",
      );
      const item = data?.track;
      if (!item) return null;
      return {
        id,
        title: `${item.name} - ${item.artist?.name || artistName}`,
        type: "music",
        source: "lastfm",
        sourceMediaType: "music",
        sourceId: createMusicId(
          item.name,
          typeof item.artist === "string"
            ? item.artist
            : item.artist?.name || "",
        ),
        description: item.wiki?.summary || `Track by ${item.artist?.name}`,
        imageUrl: getLastFmImage(item.album?.image),
        genres: item.toptags?.tag?.map((t: any) => t.name) || ["Music"],
      };
    }

    return null;
  } catch (error) {
    console.error("Error fetching details:", error);
    return null;
  }
};

export async function discoverMedia(
  category: SearchCategory = "all",
): Promise<MediaItem[]> {
  if (category === "all") {
    const settled = await Promise.allSettled(
      (["movie", "tv", "anime", "game", "music"] as MediaType[]).map((type) =>
        discoverMedia(type),
      ),
    );
    const available = settled.flatMap((result) =>
      result.status === "fulfilled" ? result.value.slice(0, 4) : [],
    );
    if (
      !available.length &&
      settled.some((result) => result.status === "rejected")
    )
      throw new Error("Discovery is unavailable.");
    return available;
  }
  if (category === "game") {
    if (!RAWG_API_KEY) throw new Error("Games are not configured.");
    const data = await fetchJson(
      "https://api.rawg.io/api/games?key=" + RAWG_API_KEY + "&page_size=20",
      "RAWG",
    );
    return (data.results || []).map(normalizeRawgMedia);
  }
  if (category === "music") {
    if (!LASTFM_API_KEY) throw new Error("Music is not configured.");
    const data = await fetchJson(
      "https://ws.audioscrobbler.com/2.0/?method=chart.gettoptracks&api_key=" +
        LASTFM_API_KEY +
        "&format=json&limit=20",
      "Last.fm",
    );
    if (data.error) throw new Error("Music is unavailable.");
    return asArray<any>(data.tracks?.track).map((item) => ({
      id: createMusicId(item.name, item.artist.name),
      type: "music",
      source: "lastfm",
      sourceMediaType: "music",
      sourceId: createMusicId(
        item.name,
        typeof item.artist === "string" ? item.artist : item.artist?.name || "",
      ),
      title: item.name + " - " + item.artist.name,
      description: "",
      imageUrl: getLastFmImage(item.image),
      genres: [],
    }));
  }
  if (!TMDB_API_KEY) throw new Error("Movies and shows are not configured.");
  const endpoint = category === "movie" ? "movie" : "tv";
  const filters =
    category === "anime" ? "&with_genres=16&with_original_language=ja" : "";
  const data = await fetchJson(
    "https://api.themoviedb.org/3/discover/" +
      endpoint +
      "?api_key=" +
      TMDB_API_KEY +
      filters,
    "TMDB",
  );
  return (data.results || [])
    .map((item: any) => normalizeTmdbMedia(item, endpoint))
    .filter((item: MediaItem) => item.type === category);
}

async function searchTmdb(query: string): Promise<MediaItem[]> {
  if (!TMDB_API_KEY) throw new Error("Movies and shows are not configured.");
  const data = await fetchJson(
    "https://api.themoviedb.org/3/search/multi?api_key=" +
      TMDB_API_KEY +
      "&query=" +
      encodeURIComponent(query),
    "TMDB",
  );
  return (data.results || [])
    .filter(
      (item: any) => item.media_type === "movie" || item.media_type === "tv",
    )
    .map((item: any) => normalizeTmdbMedia(item));
}

const RAWG_GENRE_IDS: Record<string, number> = {
  Action: 4, Indie: 51, Adventure: 3, RPG: 5, Strategy: 10, Shooter: 2,
  Casual: 40, Simulation: 14, Puzzle: 7, Arcade: 11, Platformer: 83,
  "Massively Multiplayer": 59, Racing: 1, Sports: 15, Fighting: 6,
  Family: 19, "Board Games": 28, Card: 17, Educational: 34,
};
const recommendationProviderCache = new Map<string, { expires: number; promise: Promise<MediaItem[]> }>();

function supportedTmdbGenre(name: string, endpoint: "movie" | "tv") {
  const supported = endpoint === "movie"
    ? [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 10770, 53, 10752, 37]
    : [10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10763, 10764, 10765, 10766, 10767, 10768, 37];
  return supported.find((id) => TMDB_GENRES[id].toLowerCase() === name.toLowerCase());
}

// Anime spans TMDB's TV and movie taxonomies, so map shared labels to each
// endpoint before discovery instead of silently ignoring film-only genres.
function supportedAnimeGenres(name: string, endpoint: "movie" | "tv") {
  const key = name.toLowerCase();
  const aliases: Record<string, Partial<Record<"movie" | "tv", string[]>>> = {
    "action & adventure": { movie: ["Action", "Adventure"] },
    action: { tv: ["Action & Adventure"] },
    adventure: { tv: ["Action & Adventure"] },
    "sci-fi & fantasy": { movie: ["Science Fiction", "Fantasy"] },
    "science fiction": { tv: ["Sci-Fi & Fantasy"] },
    fantasy: { tv: ["Sci-Fi & Fantasy"] },
    "war & politics": { movie: ["War"] },
    war: { tv: ["War & Politics"] },
  };
  const names = aliases[key]?.[endpoint] || [name];
  return names.flatMap((genre) => {
    const id = supportedTmdbGenre(genre, endpoint);
    return id && id !== 16 ? [id] : [];
  });
}

/** Real provider discovery only. Shared half-hour caching avoids repeat requests
 * for users with the same leading interests; it contains no private activity. */
export async function discoverRecommendationMedia(category: MediaType, preferredGenres: string[] = []): Promise<MediaItem[]> {
  if (category === "music") return [];
  const interests = [...new Set(preferredGenres)].slice(0, 2);
  const cacheKey = category + ":" + interests.join("|");
  const cached = recommendationProviderCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.promise;
  if (recommendationProviderCache.size >= RECOMMENDATION_LIMITS.providerCacheEntries)
    recommendationProviderCache.delete(recommendationProviderCache.keys().next().value!);
  const promise = loadRecommendationMedia(category, interests).catch((error) => {
    recommendationProviderCache.delete(cacheKey);
    throw error;
  });
  recommendationProviderCache.set(cacheKey, { expires: Date.now() + RECOMMENDATION_LIMITS.providerCacheMs, promise });
  return promise;
}

async function loadRecommendationMedia(category: MediaType, preferredGenres: string[]): Promise<MediaItem[]> {
  if (category === "game") {
    if (!RAWG_API_KEY) throw new Error("Games are not configured.");
    const genreIds = preferredGenres.flatMap((genre) => RAWG_GENRE_IDS[genre] ? [RAWG_GENRE_IDS[genre]] : []);
    const base = "https://api.rawg.io/api/games?key=" + RAWG_API_KEY + "&page_size=20";
    const urls = genreIds.map((id) => base + "&genres=" + id + "&ordering=-rating");
    urls.push(base + "&ordering=-added");
    if (!genreIds.length) urls.push(base + "&ordering=-rating");
    const settled = await Promise.allSettled(urls.map(async (url) => {
      const data = await fetchJson(url, "RAWG");
      return (data.results || []).map(normalizeRawgMedia) as MediaItem[];
    }));
    return collectRecommendationResults(settled);
  }
  if (!TMDB_API_KEY) throw new Error("Movies and shows are not configured.");
  const endpoint = category === "movie" ? "movie" : "tv";
  const genreIds = preferredGenres.flatMap((genre) => {
    const id = supportedTmdbGenre(genre, endpoint);
    return id ? [id] : [];
  });
  const urls: { url: string; endpoint: "movie" | "tv" }[] = [];
  const base = (type: "movie" | "tv", anime: boolean) =>
    "https://api.themoviedb.org/3/discover/" + type + "?api_key=" + TMDB_API_KEY +
    "&include_adult=false&vote_count.gte=20" + (anime ? "&with_original_language=ja" : "");
  if (category === "anime") {
    // Anime uses the union of TV and movie genres while preserving the
    // animation/Japanese filters on every provider query.
    for (const sourceType of ["tv", "movie"] as const) {
      const animeGenreIds = [...new Set(preferredGenres.flatMap((genre) => supportedAnimeGenres(genre, sourceType)))];
      if (animeGenreIds.length) urls.push({
        endpoint: sourceType,
        url: base(sourceType, true) + "&with_genres=16," + animeGenreIds.join("|") + "&sort_by=popularity.desc",
      });
    }
    urls.push({ endpoint: "tv", url: base("tv", true) + "&with_genres=16&sort_by=popularity.desc" });
    urls.push({ endpoint: "movie", url: base("movie", true) + "&with_genres=16&sort_by=popularity.desc" });
  } else {
    for (const id of genreIds) urls.push({ endpoint, url: base(endpoint, false) + "&with_genres=" + id + "&sort_by=popularity.desc" });
    urls.push({ endpoint, url: base(endpoint, false) + "&sort_by=popularity.desc" });
    if (!genreIds.length) urls.push({ endpoint, url: base(endpoint, false) + "&sort_by=vote_average.desc&vote_count.gte=100" });
  }
  const settled = await Promise.allSettled(urls.map(async ({ url, endpoint: sourceType }) => {
    const data = await fetchJson(url, "TMDB");
    return (data.results || []).map((item: any) => normalizeTmdbMedia(item, sourceType))
      .filter((item: MediaItem) => item.type === category) as MediaItem[];
  }));
  return collectRecommendationResults(settled);
}

function collectRecommendationResults(results: PromiseSettledResult<MediaItem[]>[]) {
  const available = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  if (!available.length && results.some((result) => result.status === "rejected"))
    throw new Error("Recommendations are temporarily unavailable for this category.");
  const seen = new Set<string>();
  return available.filter((item) => {
    const id = item.source + ":" + item.sourceMediaType + ":" + item.sourceId;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).slice(0, RECOMMENDATION_LIMITS.candidatesPerCategory);
}
