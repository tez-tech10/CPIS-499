"use client";

import { ChangeEvent, useState, use, useEffect } from "react";
import { MainNav } from "@/components/layout/main-nav";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Camera,
  Edit2,
  UserPlus,
  UserMinus,
  MessageCircle,
  Loader2,
  Clock,
  Calendar,
  Star,
  Gamepad2,
  ImageIcon,
} from "lucide-react";
import { PostCard } from "@/components/social/post-card";
import {
  useFirebaseApp,
  useFirestore,
  useDoc,
  useCollection,
  useMemoFirebase,
  setDocumentNonBlocking,
  deleteDocumentNonBlocking,
} from "@/firebase";
import {
  doc,
  collection,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { updateProfile } from "firebase/auth";
import { useToast } from "@/hooks/use-toast";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { useUser } from "@/firebase";
import { useRequireAuthentication } from "@/components/auth-required";
import { setFollowing } from "@/lib/social-actions";
import { ContentActions } from "@/components/moderation/content-actions";
import { targetPaths } from "@/lib/moderation";
import { Library } from "@/components/library";
import {
  LikedPosts,
  ProfileReviews,
} from "@/components/social/profile-content";
import { useNormalizedMedia } from "@/hooks/use-normalized-media";
import { canReadLikes } from "@/lib/media-model";
import { normalizeRating } from "@/lib/ratings";
import { RatingDisplay } from "@/components/rating-display";
import { type SocialPost } from "@/lib/social";
import {
  uploadUserProfileImage,
  validateProfileImage,
} from "@/lib/profile-images";

function getProfileSaveErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "Please check your connection and permissions, then try again.";
}

export default function ProfilePage({
  params,
}: {
  params: Promise<{ uid: string }>;
}) {
  const resolvedParams = use(params);
  const { user: currentUser, isUserLoading } = useUser();
  const requireAuthentication = useRequireAuthentication();
  const [followBusy, setFollowBusy] = useState(false);
  const firebaseApp = useFirebaseApp();
  const db = useFirestore();
  const { toast } = useToast();

  const profileId =
    resolvedParams.uid === "me" ? currentUser?.uid : resolvedParams.uid;
  const isOwnProfile = !!currentUser && currentUser.uid === profileId;

  // Profile Data
  const userDocRef = useMemoFirebase(() => {
    if (!db || !profileId) return null;
    return doc(db, "users", profileId);
  }, [db, currentUser, profileId]);
  const {
    data: profileData,
    isLoading: isProfileLoading,
    error: profileError,
  } = useDoc(userDocRef);

  // User's Posts
  const userPostsQuery = useMemoFirebase(() => {
    if (!db || !profileId) return null;
    return query(
      collection(db, "posts"),
      where("userId", "==", profileId),
      ...(currentUser?.uid === profileId
        ? []
        : [where("visibility", "==", "public")]),
      orderBy("createdAt", "desc"),
      limit(50),
    );
  }, [db, currentUser, profileId]);
  const {
    data: userPosts,
    isLoading: isPostsLoading,
    error: postsError,
  } = useCollection<SocialPost>(userPostsQuery);

  // User's Media List
  const userListQuery = useMemoFirebase(() => {
    if (!db || !profileId || !isOwnProfile) return null;
    return query(
      collection(db, "users", profileId, "mediaLists"),
      orderBy("updatedAt", "desc"),
      limit(4),
    );
  }, [db, profileId, isOwnProfile]);
  const { data: storedMediaList } = useCollection(userListQuery);
  const { data: userMediaList } = useNormalizedMedia(storedMediaList);

  // Follow Status
  const followRef = useMemoFirebase(() => {
    if (!db || !currentUser || !profileId || isOwnProfile) return null;
    return doc(db, "users", currentUser.uid, "following", profileId);
  }, [db, currentUser, profileId, isOwnProfile]);
  const { data: followData } = useDoc(followRef);
  const isFollowing = !!followData;

  // Followers/Following Counts (Simple fetch for MVP)
  const followersQuery = useMemoFirebase(() => {
    if (!db || !profileId) return null;
    return collection(db, "users", profileId, "followers");
  }, [db, currentUser, profileId]);
  const { data: followers } = useCollection(followersQuery);

  const followingQuery = useMemoFirebase(() => {
    if (!db || !profileId) return null;
    return collection(db, "users", profileId, "following");
  }, [db, currentUser, profileId]);
  const { data: following } = useCollection(followingQuery);

  // Edit Profile State
  const [editUsername, setEditUsername] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editAvatarFile, setEditAvatarFile] = useState<File | null>(null);
  const [editCoverFile, setEditCoverFile] = useState<File | null>(null);
  const [editAvatarPreview, setEditAvatarPreview] = useState("");
  const [editCoverPreview, setEditCoverPreview] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [avatarUploadProgress, setAvatarUploadProgress] = useState<
    number | null
  >(null);
  const [coverUploadProgress, setCoverUploadProgress] = useState<number | null>(
    null,
  );
  const [optimisticAvatarUrl, setOptimisticAvatarUrl] = useState<string | null>(
    null,
  );
  const [optimisticCoverUrl, setOptimisticCoverUrl] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (profileData) {
      setEditUsername(profileData.username || "");
      setEditBio(profileData.bio || "");
    }
  }, [profileData]);

  useEffect(() => {
    if (!editAvatarFile) {
      setEditAvatarPreview("");
      return;
    }

    const preview = URL.createObjectURL(editAvatarFile);
    setEditAvatarPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [editAvatarFile]);

  useEffect(() => {
    if (!editCoverFile) {
      setEditCoverPreview("");
      return;
    }

    const preview = URL.createObjectURL(editCoverFile);
    setEditCoverPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [editCoverFile]);

  const handleProfileImageChange = (
    event: ChangeEvent<HTMLInputElement>,
    setFile: (file: File | null) => void,
  ) => {
    const file = event.target.files?.[0] || null;
    if (!file) {
      setFile(null);
      return;
    }

    const error = validateProfileImage(file);
    if (error) {
      toast({
        variant: "destructive",
        title: "Image not accepted",
        description: error,
      });
      event.target.value = "";
      setFile(null);
      return;
    }

    setFile(file);
  };

  const handleEditOpenChange = (open: boolean) => {
    setIsEditing(open);
    if (!open) {
      setEditAvatarFile(null);
      setEditCoverFile(null);
    }
  };

  const handleFollow = async () => {
    if (!requireAuthentication() || !currentUser || !profileId || followBusy)
      return;
    setFollowBusy(true);
    try {
      await setFollowing(db, currentUser.uid, profileId, !isFollowing);
    } catch {
      toast({
        title: "Could not update follow status. Please try again.",
        variant: "destructive",
      });
    } finally {
      setFollowBusy(false);
    }
  };

  const handleSaveProfile = async () => {
    if (isSavingProfile) return;

    if (!db || !currentUser || !profileData) {
      toast({
        variant: "destructive",
        title: "Profile was not updated",
        description:
          "Your profile is still loading. Please try again in a moment.",
      });
      return;
    }

    const username = editUsername.trim();
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
      toast({
        variant: "destructive",
        title: "Username is required",
        description: "Use 3–30 letters, numbers, or underscores.",
      });
      return;
    }

    setIsSavingProfile(true);

    try {
      const existingAvatarUrl = profileData.avatarUrl || "";
      const existingCoverPhotoUrl = profileData.coverPhotoUrl || "";

      if (editAvatarFile) setAvatarUploadProgress(0);
      if (editCoverFile) setCoverUploadProgress(0);
      const [avatarUrl, coverPhotoUrl] = await Promise.all([
        editAvatarFile
          ? uploadUserProfileImage(
              firebaseApp,
              currentUser.uid,
              "avatar",
              editAvatarFile,
              undefined,
              setAvatarUploadProgress,
            )
          : Promise.resolve(existingAvatarUrl),
        editCoverFile
          ? uploadUserProfileImage(
              firebaseApp,
              currentUser.uid,
              "cover",
              editCoverFile,
              undefined,
              setCoverUploadProgress,
            )
          : Promise.resolve(existingCoverPhotoUrl),
      ]);

      // Optimistically update what the user sees immediately (Firestore listener will also update).
      setOptimisticAvatarUrl(avatarUrl || null);
      setOptimisticCoverUrl(coverPhotoUrl || null);

      await setDoc(
        doc(db, "users", currentUser.uid),
        {
          id: currentUser.uid,
          username,
          bio: editBio,
          avatarUrl,
          coverPhotoUrl,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      await updateProfile(currentUser, { displayName: username });

      handleEditOpenChange(false);
      toast({ title: "Profile updated successfully!" });
    } catch (error) {
      console.error("Profile save failed:", error);
      toast({
        variant: "destructive",
        title: "Profile was not updated",
        description: getProfileSaveErrorMessage(error),
      });
      // Roll back optimistic URLs if save failed.
      setOptimisticAvatarUrl(null);
      setOptimisticCoverUrl(null);
    } finally {
      setIsSavingProfile(false);
      setAvatarUploadProgress(null);
      setCoverUploadProgress(null);
    }
  };

  if (isUserLoading || isProfileLoading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="animate-spin text-primary size-12" />
      </div>
    );
  }

  if (!profileId)
    return (
      <div className="p-8">
        <MainNav />
        <div className="md:pl-64">
          <h1>Your profile</h1>
          <Button onClick={requireAuthentication}>
            Sign in to view your profile
          </Button>
        </div>
      </div>
    );
  if (profileError)
    return (
      <div className="p-20 text-center text-muted-foreground">
        Profile is unavailable right now.
      </div>
    );
  if (!profileData)
    return (
      <div className="p-20 text-center text-muted-foreground">
        User not found.
      </div>
    );

  const coverPhoto =
    (isOwnProfile ? optimisticCoverUrl : null) ??
    profileData.coverPhotoUrl ??
    "";
  const avatarPhoto =
    (isOwnProfile ? optimisticAvatarUrl : null) ?? profileData.avatarUrl ?? "";

  return (
    <div className="min-h-screen bg-background">
      <MainNav />
      <main className="md:pl-64 pb-20 md:pb-0">
        <div className="relative">
          {/* Header Banner */}
          <div className="h-48 md:h-72 w-full bg-primary/20 relative overflow-hidden">
            {coverPhoto ? (
              <img
                src={coverPhoto}
                alt="Cover"
                className="w-full h-full object-cover opacity-60"
              />
            ) : (
              <div className="w-full h-full bg-muted flex items-center justify-center text-muted-foreground">
                <ImageIcon className="size-10" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-background to-transparent" />
          </div>

          <div className="max-w-6xl mx-auto px-6">
            <div className="relative -mt-20 md:-mt-24 flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="flex flex-col md:flex-row md:items-end gap-6">
                <Avatar className="size-32 md:w-44 md:h-44 border-[6px] border-background shadow-2xl rounded-[2.5rem] bg-card">
                  <AvatarImage
                    src={avatarPhoto || undefined}
                    className="object-cover"
                  />
                  <AvatarFallback className="text-4xl font-bold">
                    {profileData.username?.[0]}
                  </AvatarFallback>
                </Avatar>
                <div className="pb-4 space-y-1">
                  <h1 className="text-3xl md:text-4xl font-bold tracking-tight">
                    {profileData.username}
                  </h1>
                  <p className="text-muted-foreground font-medium">
                    {profileData.bio || "No bio yet."}
                  </p>
                  <div className="flex gap-6 pt-3">
                    <Link
                      href={`/profile/${profileId}/followers`}
                      className="flex flex-col hover:opacity-70 transition-opacity"
                    >
                      <span className="font-bold text-xl">
                        {followers?.length || 0}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                        Followers
                      </span>
                    </Link>
                    <Link
                      href={`/profile/${profileId}/following`}
                      className="flex flex-col hover:opacity-70 transition-opacity"
                    >
                      <span className="font-bold text-xl">
                        {following?.length || 0}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                        Following
                      </span>
                    </Link>
                    <div className="flex flex-col">
                      <span className="font-bold text-xl">
                        {userPosts?.length || 0}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                        Pulses
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex gap-3 pb-4">
                {isOwnProfile ? (
                  <Dialog open={isEditing} onOpenChange={handleEditOpenChange}>
                    <DialogTrigger asChild>
                      <Button className="rounded-full gap-2 px-8 font-bold shadow-xl shadow-primary/20 h-12">
                        <Edit2 className="size-4" />
                        Edit Profile
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="rounded-3xl max-w-md">
                      <DialogHeader>
                        <DialogTitle>Edit Your Profile</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label>Profile Photo</Label>
                          <div className="flex items-center gap-4">
                            <Avatar className="size-20 border">
                              <AvatarImage
                                src={
                                  editAvatarPreview || avatarPhoto || undefined
                                }
                                className="object-cover"
                              />
                              <AvatarFallback>
                                {editUsername?.[0]?.toUpperCase() || (
                                  <Camera className="size-6" />
                                )}
                              </AvatarFallback>
                            </Avatar>
                            <Input
                              type="file"
                              accept="image/*"
                              className="h-12 rounded-xl"
                              onChange={(event) =>
                                handleProfileImageChange(
                                  event,
                                  setEditAvatarFile,
                                )
                              }
                            />
                          </div>
                          {avatarUploadProgress !== null && (
                            <p className="text-xs text-muted-foreground">
                              Saving profile photo... {avatarUploadProgress}%
                            </p>
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label>Cover Photo</Label>
                          <label className="block cursor-pointer overflow-hidden rounded-2xl border bg-muted/40">
                            {editCoverPreview || coverPhoto ? (
                              <img
                                src={editCoverPreview || coverPhoto}
                                alt="Selected cover"
                                className="h-32 w-full object-cover"
                              />
                            ) : (
                              <div className="h-32 w-full flex items-center justify-center text-muted-foreground">
                                <ImageIcon className="size-6" />
                              </div>
                            )}
                            <Input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={(event) =>
                                handleProfileImageChange(
                                  event,
                                  setEditCoverFile,
                                )
                              }
                            />
                          </label>
                          {coverUploadProgress !== null && (
                            <p className="text-xs text-muted-foreground">
                              Saving cover photo... {coverUploadProgress}%
                            </p>
                          )}
                        </div>

                        <div className="space-y-2">
                          <Label>Username</Label>
                          <Input
                            value={editUsername}
                            onChange={(e) => setEditUsername(e.target.value)}
                            placeholder="Username"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Bio</Label>
                          <Textarea
                            value={editBio}
                            onChange={(e) => setEditBio(e.target.value)}
                            placeholder="Tell us about yourself..."
                            className="resize-none"
                          />
                        </div>
                      </div>
                      <DialogFooter>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => handleEditOpenChange(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          onClick={handleSaveProfile}
                          disabled={isSavingProfile || !editUsername.trim()}
                        >
                          {isSavingProfile && (
                            <Loader2 className="size-4 animate-spin mr-2" />
                          )}
                          Save Changes
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                ) : (
                  <>
                    <Button
                      variant={isFollowing ? "outline" : "default"}
                      className="rounded-full gap-2 px-10 font-bold h-12 shadow-lg"
                      onClick={handleFollow}
                      disabled={followBusy}
                    >
                      {isFollowing ? (
                        <>
                          <UserMinus className="size-4" />
                          Unfollow
                        </>
                      ) : (
                        <>
                          <UserPlus className="size-4" />
                          Follow
                        </>
                      )}
                    </Button>
                    <ContentActions
                      className="size-12 rounded-full"
                      target={{
                        type: "user",
                        path: targetPaths.user(profileId),
                        ownerId: profileId,
                        preview: `${profileData.username || ""} — ${profileData.bio || ""}`,
                      }}
                    />
                  </>
                )}
              </div>
            </div>

            <div className="mt-12 grid grid-cols-1 lg:grid-cols-4 gap-8">
              <div className="lg:col-span-1 space-y-6">
                <h3 className="text-xl font-bold flex items-center gap-2">
                  <Star className="size-5 text-primary" />
                  Stats
                </h3>
                <div className="grid grid-cols-2 lg:grid-cols-1 gap-4">
                  <StatCard
                    icon={<Clock className="size-5" />}
                    label="Recent posts"
                    value={String(userPosts?.length || 0)}
                  />
                  <StatCard
                    icon={<Calendar className="size-5" />}
                    label="Joined"
                    value={
                      profileData.createdAt?.toDate
                        ? formatDistanceToNow(profileData.createdAt.toDate())
                        : "Recently"
                    }
                  />
                </div>

                {isOwnProfile && (
                  <div className="space-y-4 pt-4 border-t">
                    <h3 className="font-bold flex items-center gap-2">
                      <Gamepad2 className="size-4" />
                      Activity
                    </h3>
                    <div className="space-y-3">
                      {userMediaList && userMediaList.length > 0 ? (
                        userMediaList.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center gap-3 p-2 bg-white/50 rounded-xl"
                          >
                            {item.posterUrl ? (
                              <img
                                src={item.posterUrl}
                                alt={item.title}
                                className="w-10 h-14 rounded-lg object-cover"
                              />
                            ) : (
                              <div className="w-10 h-14 rounded-lg bg-muted flex items-center justify-center text-[10px] font-bold text-muted-foreground">
                                {item.title?.[0] || "?"}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">
                                {item.title}
                              </p>
                              <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-tighter">
                                {item.status}
                              </p>
                              <RatingDisplay normalizedRating={normalizeRating(item)} className="text-xs" />
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-muted-foreground italic">
                          No tracked items yet.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-3 space-y-8">
                <Tabs defaultValue="posts" className="w-full">
                  <TabsList className="overflow-x-auto w-full justify-start bg-transparent border-b rounded-none h-12 p-0 gap-10">
                    <TabsTrigger
                      value="posts"
                      className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-4 data-[state=active]:border-primary rounded-none h-full px-2 text-lg font-bold"
                    >
                      Pulses
                    </TabsTrigger>
                    {isOwnProfile && (
                      <TabsTrigger
                        value="collection"
                        className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-4 data-[state=active]:border-primary rounded-none h-full px-2 text-lg font-bold"
                      >
                        Full Collection
                      </TabsTrigger>
                    )}
                    <TabsTrigger value="reviews">Reviews</TabsTrigger>
                    {canReadLikes(
                      profileId,
                      currentUser?.uid,
                      profileData.showLikesPublicly !== false,
                    ) && <TabsTrigger value="likes">Likes</TabsTrigger>}
                    {!isOwnProfile &&
                      profileData.showListsPublicly === true && (
                        <TabsTrigger value="public-collection">
                          Collection
                        </TabsTrigger>
                      )}
                  </TabsList>
                  <TabsContent value="reviews">
                    <ProfileReviews userId={profileId} />
                  </TabsContent>
                  {canReadLikes(
                    profileId,
                    currentUser?.uid,
                    profileData.showLikesPublicly !== false,
                  ) && (
                    <TabsContent value="likes">
                      <LikedPosts userId={profileId} />
                    </TabsContent>
                  )}
                  {!isOwnProfile && profileData.showListsPublicly === true && (
                    <TabsContent value="public-collection">
                      <Library userId={profileId} />
                    </TabsContent>
                  )}

                  <TabsContent value="posts" className="mt-8 space-y-6">
                    {isPostsLoading ? (
                      <div className="flex justify-center py-10">
                        <Loader2 className="animate-spin text-primary" />
                      </div>
                    ) : postsError ? (
                      <div className="text-center py-20 text-muted-foreground bg-white/50 border border-dashed rounded-[3rem]">
                        Pulses are unavailable right now.
                      </div>
                    ) : userPosts && userPosts.length > 0 ? (
                      userPosts.map((post) => (
                        <PostCard key={post.id} post={post} />
                      ))
                    ) : (
                      <div className="text-center py-20 text-muted-foreground bg-white/50 border border-dashed rounded-[3rem]">
                        {isOwnProfile
                          ? "You haven't posted anything yet."
                          : "This user hasn't posted anything yet."}
                      </div>
                    )}
                  </TabsContent>

                  {isOwnProfile && (
                    <TabsContent value="collection" className="mt-8">
                      <Library userId={profileId} />
                    </TabsContent>
                  )}
                </Tabs>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <Card className="border-none shadow-xl shadow-primary/5 rounded-3xl overflow-hidden bg-white hover:translate-y-[-2px] transition-transform">
      <CardContent className="p-4 flex items-center gap-4">
        <div className="size-10 bg-primary/10 rounded-xl flex items-center justify-center text-primary">
          {icon}
        </div>
        <div>
          <p className="text-lg font-bold leading-none">{value}</p>
          <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider mt-1">
            {label}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
