export type GifResult = {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
};
export async function searchGifs(query: string): Promise<GifResult[]> {
  const response = await fetch("/api/gifs?" + new URLSearchParams({ query }));
  if (!response.ok) throw new Error("GIF search is unavailable.");
  return response.json();
}
