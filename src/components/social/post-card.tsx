"use client";
import { useNormalizedMedia } from "@/hooks/use-normalized-media";
import { mediaLabels } from "@/lib/media-model";
import { CommentAttachment, type CommentMedia } from "./comment-attachment";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  addDoc,
  collection,
  doc,
  limit,
  orderBy,
  query,
  serverTimestamp,
  deleteDoc,
} from "firebase/firestore";
import { Heart, MessageSquare, Share2 } from "lucide-react";
import {
  useCollection,
  useDoc,
  useFirestore,
  useMemoFirebase,
  useUser,
} from "@/firebase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Author } from "./author";
import { useRequireAuthentication } from "@/components/auth-required";
import { useToast } from "@/hooks/use-toast";
import { toggleLike } from "@/lib/social-actions";
import type { SocialPost, PostComment } from "@/lib/social";
import { ContentActions } from "@/components/moderation/content-actions";
import { targetPaths } from "@/lib/moderation";

export function PostCard({
  post,
}: {
  post: SocialPost & { likesCount?: number };
}) {
  const normalizedTags = useNormalizedMedia(post.taggedMedia);
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const requireAuthentication = useRequireAuthentication();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const myLikeRef = useMemoFirebase(
    () => (user ? doc(db, "posts", post.id, "likes", user.uid) : null),
    [db, post.id, user?.uid],
  );
  const { data: myLike } = useDoc(myLikeRef);
  async function like() {
    if (!requireAuthentication() || !user || busy) return;
    setBusy(true);
    try {
      await toggleLike(db, user.uid, post.id);
    } catch {
      toast({
        variant: "destructive",
        title: "Could not save your reaction. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(
        location.origin + "/posts/" + post.id,
      );
      toast({ title: "Post link copied" });
    } catch {
      toast({
        title: "Could not copy the link",
        description: "Open the post using its date to copy the address.",
      });
    }
  }
  return (
    <article className="rounded-3xl border bg-card p-5 sm:p-6 space-y-4 shadow-sm">
      <div className="flex justify-between gap-3">
        <Author userId={post.userId} />
        <div className="flex items-start gap-1">
          <Link
            href={"/posts/" + post.id}
            className="text-xs text-muted-foreground pt-2"
          >
            {post.createdAt
              ?.toDate?.()
              .toLocaleDateString("en-US", { timeZone: "UTC" }) || "Just now"}
          </Link>
          <ContentActions
            target={{
              type: "post",
              path: targetPaths.post(post.id),
              ownerId: post.userId,
              preview: post.content,
            }}
          />
        </div>
      </div>
      <p className="whitespace-pre-wrap break-words">{post.content}</p>
      {!!post.taggedMedia?.length && (
        <div className="flex flex-wrap gap-2">
          {normalizedTags.data.map((media) => (
            <Link
              key={media.type + "_" + media.id}
              className="rounded-full bg-secondary px-3 py-1 text-sm text-primary"
              href={"/media/" + media.type + "/" + encodeURIComponent(media.id)}
            >
              {media.title} · {mediaLabels[media.type]}
            </Link>
          ))}
        </div>
      )}
      {post.mediaUrl && (
        <img
          src={post.mediaUrl}
          alt="Attached post media"
          className="w-full max-h-[520px] object-contain rounded-2xl"
        />
      )}
      <div className="flex flex-wrap gap-3 border-t pt-3">
        <Button
          variant="ghost"
          onClick={like}
          disabled={busy}
          aria-pressed={!!myLike}
          aria-label={myLike ? "Unlike post" : "Like post"}
        >
          <Heart
            className={myLike ? "fill-accent text-accent size-4" : "size-4"}
          />
          {post.likesCount || 0}
        </Button>
        <Button
          variant="ghost"
          onClick={() => setCommentsOpen(!commentsOpen)}
          aria-expanded={commentsOpen}
        >
          <MessageSquare className="size-4" />
          Comments
        </Button>
        <Button variant="ghost" onClick={share} aria-label="Share post">
          <Share2 className="size-4" />
        </Button>
      </div>
      {commentsOpen && <CommentThread postId={post.id} />}
    </article>
  );
}
function CommentThread({
  postId,
  commentId,
}: {
  postId: string;
  commentId?: string;
}) {
  const db = useFirestore();
  const { user } = useUser();
  const requireAuthentication = useRequireAuthentication();
  const { toast } = useToast();
  const [content, setContent] = useState("");
  const [media, setMedia] = useState<CommentMedia | null>(null);
  const [preparingMedia, setPreparingMedia] = useState(false);
  const [busy, setBusy] = useState(false);
  const target = useMemoFirebase(
    () =>
      commentId
        ? collection(db, "posts", postId, "comments", commentId, "replies")
        : collection(db, "posts", postId, "comments"),
    [db, postId, commentId],
  );
  const commentsQuery = useMemoFirebase(
    () => query(target, orderBy("createdAt", "asc"), limit(100)),
    [target],
  );
  const { data, isLoading, error } = useCollection<PostComment>(commentsQuery);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !requireAuthentication() ||
      !user ||
      (!content.trim() && !media) ||
      busy ||
      preparingMedia
    )
      return;
    setBusy(true);
    try {
      await addDoc(target, {
        postId,
        ...(commentId ? { commentId } : {}),
        userId: user.uid,
        content: content.trim(),
        ...(media || {}),
        createdAt: serverTimestamp(),
      });
      setContent("");
      setMedia(null);
    } catch {
      toast({
        variant: "destructive",
        title: "Your comment could not be saved. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 border-t pt-4">
      <form onSubmit={submit} className="space-y-3">
        <Input
          aria-label={commentId ? "Write a reply" : "Write a comment"}
          maxLength={2000}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          placeholder={commentId ? "Write a reply…" : "Write a comment…"}
        />
        <CommentAttachment
          value={media}
          onChange={setMedia}
          disabled={busy}
          onPreparing={setPreparingMedia}
        />
        <Button disabled={busy || preparingMedia} type="submit">
          {busy ? "Saving…" : "Send"}
        </Button>
      </form>
      {isLoading ? (
        <p role="status">Loading comments…</p>
      ) : error ? (
        <p role="alert">Comments are unavailable.</p>
      ) : !data?.length ? (
        <p className="text-muted-foreground text-sm">
          No {commentId ? "replies" : "comments"} yet.
        </p>
      ) : (
        data.map((comment) => (
          <Comment
            key={comment.id}
            comment={comment}
            postId={postId}
            parentCommentId={commentId}
            reply={!!commentId}
            onDelete={async () => {
              try {
                await deleteDoc(doc(target, comment.id));
              } catch {
                toast({
                  title: "Could not delete comment",
                  variant: "destructive",
                });
              }
            }}
          />
        ))
      )}
      {data?.length === 100 && (
        <p className="text-xs text-muted-foreground">
          Showing the first 100 comments.
        </p>
      )}
    </section>
  );
}
function Comment({
  comment,
  postId,
  parentCommentId,
  reply,
  onDelete,
}: {
  comment: PostComment;
  postId: string;
  parentCommentId?: string;
  reply: boolean;
  onDelete: () => void;
}) {
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const requireAuthentication = useRequireAuthentication();
  return (
    <div className="rounded-2xl bg-secondary/60 p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <Author userId={comment.userId} />
        <ContentActions
          target={
            parentCommentId
              ? {
                  type: "reply",
                  path: targetPaths.reply(postId, parentCommentId, comment.id),
                  ownerId: comment.userId,
                  preview: comment.content,
                }
              : {
                  type: "comment",
                  path: targetPaths.comment(postId, comment.id),
                  ownerId: comment.userId,
                  preview: comment.content,
                }
          }
        />
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">
        {comment.content}
      </p>
      {comment.mediaUrl && (
        <img
          src={comment.mediaUrl}
          alt={comment.mediaType === "gif" ? "Comment GIF" : "Comment image"}
          className="max-h-80 max-w-full rounded-xl object-contain"
        />
      )}
      {!reply && (
        <>
          <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
            View replies
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (requireAuthentication()) setOpen(true);
            }}
          >
            Reply
          </Button>
        </>
      )}
      {user?.uid === comment.userId && (
        <Button variant="ghost" size="sm" onClick={onDelete}>
          Delete
        </Button>
      )}
      {open && <CommentThread postId={postId} commentId={comment.id} />}
    </div>
  );
}
