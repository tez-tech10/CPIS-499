"use client";
import { mediaLabels } from "@/lib/media-model";
import { useEffect, useState } from "react";
import { searchMedia, type MediaItem } from "@/lib/media-service";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
export function MediaPicker({
  onSelect,
}: {
  onSelect: (media: MediaItem) => void;
}) {
  const [text, setText] = useState("");
  const [results, setResults] = useState<MediaItem[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    setResults([]);
    if (!text.trim()) {
      setMessage("");
      return;
    }
    setMessage("Searching…");
    const timer = setTimeout(async () => {
      try {
        const found = await searchMedia(text);
        if (active) {
          setResults(found);
          setMessage(found.length ? "" : "No titles found.");
        }
      } catch {
        if (active) setMessage("Media search is unavailable.");
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [text]);
  return (
    <div className="space-y-2">
      <Input
        aria-label="Tag media"
        placeholder="Tag a movie, show, anime, game, or song…"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
      <div className="max-h-48 overflow-y-auto">
        {results.map((media) => (
          <Button
            key={media.type + "_" + media.id}
            variant="ghost"
            className="w-full justify-start h-auto whitespace-normal text-left"
            onClick={() => {
              onSelect(media);
              setText("");
              setResults([]);
            }}
          >
            {media.title} · {mediaLabels[media.type]}
          </Button>
        ))}
      </div>
    </div>
  );
}
