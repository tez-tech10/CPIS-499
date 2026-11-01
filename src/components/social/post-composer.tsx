"use client";
import { mediaSourceFields } from "@/lib/media-model";
import { GifPickerDialog } from "./gif-picker";

import { ChangeEvent, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { addDoc, collection, doc, serverTimestamp } from "firebase/firestore";
import { ImageIcon, Laugh, Loader2, X } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useOwnSuspension } from "@/hooks/use-moderation";
import { type GifResult } from "@/lib/gif-service";
import { createLocalImageDataUrl } from "@/lib/profile-images";
import { MediaPicker } from "@/components/media-picker";
import { getUserMediaDocId, type MediaItem } from "@/lib/media-service";
import { useDoc, useFirestore, useMemoFirebase } from "@/firebase";

const MAX_IMAGE_SIZE = 8 * 1024 * 1024;

export function PostComposer({ user }: { user: User }) {
  const db = useFirestore();
  const suspension = useOwnSuspension();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const profileRef = useMemoFirebase(
    () => doc(db, "users", user.uid),
    [db, user.uid],
  );
  const { data: profile } = useDoc<{
    avatarUrl?: string;
    displayName?: string;
    username?: string;
    showPostsPublicly?: boolean;
  }>(profileRef);

  const [taggedMedia, setTaggedMedia] = useState<MediaItem[]>([]);
  const [postContent, setPostContent] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedGif, setSelectedGif] = useState<GifResult | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [isGifPickerOpen, setIsGifPickerOpen] = useState(false);
  const [isPosting, setIsPosting] = useState(false);

  useEffect(() => {
    if (!selectedFile) {
      setMediaPreview(selectedGif?.url || null);
      return;
    }

    const previewUrl = URL.createObjectURL(selectedFile);
    setMediaPreview(previewUrl);

    return () => URL.revokeObjectURL(previewUrl);
  }, [selectedFile, selectedGif]);

  const clearMedia = () => {
    setSelectedFile(null);
    setSelectedGif(null);
    setMediaPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({
        variant: "destructive",
        title: "Choose an image file",
        description: "Photos and local GIF files are supported.",
      });
      clearMedia();
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      toast({
        variant: "destructive",
        title: "Image is too large",
        description: "Please choose an image under 8 MB.",
      });
      clearMedia();
      return;
    }

    setSelectedFile(file);
    setSelectedGif(null);
  };

  const handleGifSelect = (gif: GifResult) => {
    setSelectedGif(gif);
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setIsGifPickerOpen(false);
  };

  const prepareSelectedFile = async (file: File) => {
    return createLocalImageDataUrl("post", file);
  };

  const handleCreatePost = async () => {
    const content = postContent.trim();
    if ((!content && !selectedFile && !selectedGif) || isPosting) return;

    setIsPosting(true);
    try {
      let mediaData: { mediaUrl?: string; mediaType?: "image" | "gif" } = {};

      if (selectedFile) {
        const mediaUrl = await prepareSelectedFile(selectedFile);
        mediaData = {
          mediaUrl,
          mediaType: "image",
        };
      } else if (selectedGif) {
        mediaData = {
          mediaUrl: selectedGif.url,
          mediaType: "gif",
        };
      }

      await addDoc(collection(db, "posts"), {
        userId: user.uid,
        content,
        ...mediaData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        likesCount: 0,
        visibility: profile?.showPostsPublicly === false ? "private" : "public",
        taggedMedia: taggedMedia.map((media) => ({
          id: media.id,
          type: media.type,
          title: media.title,
          ...mediaSourceFields(media),
        })),
        taggedMediaKeys: taggedMedia.map(getUserMediaDocId),
      });

      setPostContent("");
      setTaggedMedia([]);
      clearMedia();
    } catch {
      toast({
        variant: "destructive",
        title: "Post was not published",
        description: "Please check the image size and try again.",
      });
    } finally {
      setIsPosting(false);
    }
  };

  const canPost = !!postContent.trim() || !!selectedFile || !!selectedGif;

  if (suspension.suspended)
    return (
      <Card className="rounded-[2rem] border-destructive/40 bg-destructive/5">
        <CardContent className="p-6 space-y-1">
          <p className="font-bold text-destructive">Your account is suspended</p>
          <p className="text-sm text-muted-foreground">
            You can still browse, but you can&apos;t post, comment or review
            until a moderator lifts the suspension.
            {suspension.reason ? ` Reason: ${suspension.reason}` : ""}
          </p>
        </CardContent>
      </Card>
    );

  return (
    <Card className="border-none shadow-xl shadow-primary/5 rounded-[2rem] overflow-hidden bg-white/50 backdrop-blur-sm">
      <CardContent className="p-6">
        <div className="flex gap-4">
          <Avatar className="size-12 shadow-md">
            <AvatarImage
              src={profile?.avatarUrl || user.photoURL || undefined}
            />
            <AvatarFallback>
              {profile?.username?.[0] || user.displayName?.[0] || "U"}
            </AvatarFallback>
          </Avatar>

          <div className="flex-1 space-y-4 min-w-0">
            <Textarea
              placeholder="What's on your mind?"
              className="min-h-[60px] border-none resize-none focus-visible:ring-0 p-0 text-lg bg-transparent placeholder:text-muted-foreground/60"
              aria-label="Post content"
              maxLength={5000}
              value={postContent}
              onChange={(event) => setPostContent(event.target.value)}
            />

            <MediaPicker
              onSelect={(media) =>
                setTaggedMedia((current) =>
                  current.some(
                    (item) =>
                      getUserMediaDocId(item) === getUserMediaDocId(media),
                  )
                    ? current
                    : [...current, media].slice(0, 5),
                )
              }
            />
            <div className="flex flex-wrap gap-2">
              {taggedMedia.map((media) => (
                <Button
                  key={getUserMediaDocId(media)}
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setTaggedMedia((current) =>
                      current.filter(
                        (item) =>
                          getUserMediaDocId(item) !== getUserMediaDocId(media),
                      ),
                    )
                  }
                >
                  {media.title} ×
                </Button>
              ))}
            </div>
            {mediaPreview && (
              <div className="relative overflow-hidden rounded-2xl bg-muted/50 border">
                <img
                  src={mediaPreview}
                  alt="Selected post media"
                  className="max-h-80 w-full object-contain"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="absolute right-3 top-3 rounded-full shadow-md"
                  aria-label="Remove attachment"
                  onClick={clearMedia}
                >
                  <X className="size-4" />
                </Button>
              </div>
            )}

            <div className="flex justify-between items-center pt-2">
              <div className="flex gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.gif"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rounded-xl text-muted-foreground hover:bg-primary/10 hover:text-primary"
                  aria-label="Attach image"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon className="size-5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rounded-xl text-muted-foreground hover:bg-primary/10 hover:text-primary"
                  aria-label="Choose GIF"
                  onClick={() => setIsGifPickerOpen(true)}
                >
                  <Laugh className="size-5" />
                </Button>
              </div>

              <Button
                disabled={!canPost || isPosting}
                className="rounded-full px-8 font-bold shadow-lg shadow-primary/20"
                onClick={handleCreatePost}
              >
                {isPosting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Post"
                )}
              </Button>
            </div>
          </div>
        </div>
      </CardContent>

      <GifPickerDialog
        open={isGifPickerOpen}
        onOpenChange={setIsGifPickerOpen}
        onSelect={handleGifSelect}
      />
    </Card>
  );
}
