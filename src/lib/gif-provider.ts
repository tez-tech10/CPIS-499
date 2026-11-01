export type GifResult = {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
};

const GIF_API_KEY =
  process.env.GIF_API_KEY || "";
const GIF_LIMIT = 18;

function normalizeGiphyResults(data: any): GifResult[] {
  if (!Array.isArray(data?.data)) return [];

  return data.data
    .map((item: any) => {
      const previewUrl =
        item.images?.fixed_width_small?.url || item.images?.preview_gif?.url;
      const url =
        item.images?.original?.url ||
        item.images?.fixed_width?.url ||
        previewUrl;

      if (!item.id || !previewUrl || !url) return null;

      return {
        id: item.id,
        title: item.title || "GIF",
        previewUrl,
        url,
      };
    })
    .filter(Boolean);
}

function normalizeTenorResults(data: any): GifResult[] {
  if (!Array.isArray(data?.results)) return [];

  return data.results
    .map((item: any) => {
      const gif = item.media_formats?.gif || item.media_formats?.mediumgif;
      const preview =
        item.media_formats?.tinygif || item.media_formats?.nanogif || gif;

      if (!item.id || !preview?.url || !gif?.url) return null;

      return {
        id: item.id,
        title: item.content_description || "GIF",
        previewUrl: preview.url,
        url: gif.url,
      };
    })
    .filter(Boolean);
}

async function fetchJson(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("GIF request failed");
  return response.json();
}

export async function searchGifs(query: string): Promise<GifResult[]> {
  if (!GIF_API_KEY) throw new Error("GIF search is not configured.");

  const trimmedQuery = query.trim();
  const giphyEndpoint = trimmedQuery
    ? `https://api.giphy.com/v1/gifs/search?api_key=${GIF_API_KEY}&q=${encodeURIComponent(trimmedQuery)}&limit=${GIF_LIMIT}&rating=g`
    : `https://api.giphy.com/v1/gifs/trending?api_key=${GIF_API_KEY}&limit=${GIF_LIMIT}&rating=g`;

  try {
    const data = await fetchJson(giphyEndpoint);
    const results = normalizeGiphyResults(data);
    if (results.length > 0) return results;
  } catch {
    // Some GIF keys are Tenor keys. Fall through and try Tenor with the same key.
  }

  const tenorEndpoint = trimmedQuery
    ? `https://tenor.googleapis.com/v2/search?key=${GIF_API_KEY}&q=${encodeURIComponent(trimmedQuery)}&limit=${GIF_LIMIT}&media_filter=gif,tinygif&contentfilter=medium`
    : `https://tenor.googleapis.com/v2/featured?key=${GIF_API_KEY}&limit=${GIF_LIMIT}&media_filter=gif,tinygif&contentfilter=medium`;

  try {
    const data = await fetchJson(tenorEndpoint);
    return normalizeTenorResults(data);
  } catch {
    throw new Error("GIF search is unavailable.");
  }
}
