"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { GifPickerDialog } from "./gif-picker";
import { createLocalImageDataUrl } from "@/lib/profile-images";
import { useRequireAuthentication } from "@/components/auth-required";
import { useToast } from "@/hooks/use-toast";
export type CommentMedia = { mediaUrl: string; mediaType: "image" | "gif" };
export function CommentAttachment({
  value,
  onChange,
  disabled,
  onPreparing,
}: {
  value: CommentMedia | null;
  onChange: (value: CommentMedia | null) => void;
  disabled: boolean;
  onPreparing: (busy: boolean) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const requireAuthentication = useRequireAuthentication();
  const { toast } = useToast();
  async function selectFile(file?: File) {
    if (!file || !requireAuthentication()) return;
    setPreparing(true);
    onPreparing(true);
    try {
      let mediaUrl: string;
      if (file.type === "image/gif") {
        // Keep animation rather than converting the first frame to JPEG.
        if (file.size > 500000)
          throw new Error("Choose a GIF under 500 KB, or use the GIF picker.");
        mediaUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read this GIF."));
          reader.readAsDataURL(file);
        });
      } else mediaUrl = await createLocalImageDataUrl("post", file);
      onChange({
        mediaUrl,
        mediaType: file.type === "image/gif" ? "gif" : "image",
      });
    } catch (error) {
      toast({
        title: "Attachment not added",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setPreparing(false);
      onPreparing(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  return (
    <div className="space-y-2">
      <input
        aria-label="Comment attachment file"
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={(event) => void selectFile(event.target.files?.[0])}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || preparing}
          onClick={() => {
            if (requireAuthentication()) fileInput.current?.click();
          }}
        >
          Attach picture
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || preparing}
          onClick={() => {
            if (requireAuthentication()) setGifOpen(true);
          }}
        >
          Attach GIF
        </Button>
        {preparing && <span role="status">Preparing attachment…</span>}
      </div>
      {value && (
        <div className="space-y-2">
          <img
            src={value.mediaUrl}
            alt="Comment attachment preview"
            className="max-h-60 max-w-full rounded-xl object-contain"
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            Remove attachment
          </Button>
        </div>
      )}
      <GifPickerDialog
        open={gifOpen}
        onOpenChange={setGifOpen}
        onSelect={(gif) => {
          onChange({ mediaUrl: gif.url, mediaType: "gif" });
          setGifOpen(false);
        }}
      />
    </div>
  );
}
