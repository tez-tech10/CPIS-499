"use client";
import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchGifs, type GifResult } from "@/lib/gif-service";
export function GifPickerDialog({
  open,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (gif: GifResult) => void;
}) {
  const [query, setQuery] = useState("");
  const [gifUrl, setGifUrl] = useState("");
  const [urlError, setUrlError] = useState("");
  function handleGifLink() {
    try {
      const url = new URL(gifUrl.trim());
      if (url.protocol !== "https:") throw new Error();
      onSelect({
        id: url.href,
        title: "Attached GIF",
        url: url.href,
        previewUrl: url.href,
      });
      setGifUrl("");
      setUrlError("");
    } catch {
      setUrlError("Enter a complete HTTPS image or GIF link.");
    }
  }
  const [results, setResults] = useState<GifResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const hasGifKey = true;
  const [gifError, setGifError] = useState("");

  useEffect(() => {
    if (!open || !hasGifKey) return;

    let isActive = true;
    const timeout = window.setTimeout(
      async () => {
        setIsLoading(true);
        setGifError("");
        try {
          const gifs = await searchGifs(query);
          if (isActive) setResults(gifs);
        } catch {
          if (isActive) {
            setResults([]);
            setGifError(
              "GIF search is unavailable. Paste a GIF link above or attach a local GIF file.",
            );
          }
        } finally {
          if (isActive) setIsLoading(false);
        }
      },
      query.trim() ? 300 : 0,
    );

    return () => {
      isActive = false;
      window.clearTimeout(timeout);
    };
  }, [hasGifKey, open, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choose a GIF</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="gif-url">Paste a GIF link</label>
            <div className="flex gap-2">
              <Input
                id="gif-url"
                value={gifUrl}
                onChange={(event) => setGifUrl(event.target.value)}
                placeholder="https://…/image.gif"
              />
              <Button
                type="button"
                onClick={handleGifLink}
                disabled={!gifUrl.trim()}
              >
                Use GIF
              </Button>
            </div>
            {urlError && <p role="alert">{urlError}</p>}
            <p className="text-xs text-muted-foreground">
              Or attach a GIF file using Attach picture.
            </p>
          </div>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search GIFs"
              className="rounded-full pl-10"
            />
          </div>

          {!hasGifKey ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              GIF search is not configured.
            </div>
          ) : isLoading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
          ) : results.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[420px] overflow-y-auto pr-1">
              {results.map((gif) => (
                <button
                  key={gif.id}
                  type="button"
                  onClick={() => onSelect(gif)}
                  className="overflow-hidden rounded-2xl bg-muted aspect-video border hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <img
                    src={gif.previewUrl}
                    alt={gif.title}
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {gifError || "No GIFs found."}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
