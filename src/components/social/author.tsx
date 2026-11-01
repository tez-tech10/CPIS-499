"use client";
import Link from "next/link";
import { useProfile } from "@/hooks/use-profile";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";

export function Author({ userId }: { userId: string }) {
  const profile = useProfile(userId);
  const name = profile?.username || profile?.displayName || "YML member";
  return (
    <Link
      href={`/profile/${encodeURIComponent(userId)}`}
      className="flex min-w-0 items-center gap-3 hover:text-primary"
    >
      <Avatar className="size-9">
        <AvatarImage src={profile?.avatarUrl} />
        <AvatarFallback>{name[0]}</AvatarFallback>
      </Avatar>
      <span className="font-semibold truncate">{name}</span>
    </Link>
  );
}
