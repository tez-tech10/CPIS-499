"use client";

import { useMemo, useState } from "react";
import { collection, limit, query } from "firebase/firestore";
import { Search, ShieldCheck, ShieldOff, ShieldPlus, UserCheck } from "lucide-react";
import {
  useCollection,
  useFirestore,
  useMemoFirebase,
  useUser,
} from "@/firebase";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Author } from "@/components/social/author";
import { useToast } from "@/hooks/use-toast";
import {
  grantAdmin,
  revokeAdmin,
  suspendUser,
  unsuspendUser,
  type StaffRole,
} from "@/lib/moderation";
import { EmptyState, RoleBadge, timeAgo } from "./shared";
import type { Timestamp } from "firebase/firestore";

type Member = {
  id: string;
  username?: string;
  createdAt?: Timestamp;
};
type Filter = "all" | "staff" | "suspended";

export function MembersPanel({ isSuperadmin }: { isSuperadmin: boolean }) {
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [suspending, setSuspending] = useState<Member | null>(null);
  const [reason, setReason] = useState("");

  const members = useCollection<Omit<Member, "id">>(
    useMemoFirebase(() => query(collection(db, "users"), limit(1000)), [db]),
  );
  const roles = useCollection<{ role: StaffRole }>(
    useMemoFirebase(() => collection(db, "roles"), [db]),
  );
  const suspensions = useCollection<{ reason?: string; createdAt?: Timestamp }>(
    useMemoFirebase(() => collection(db, "suspensions"), [db]),
  );

  const roleOf = useMemo(
    () => new Map((roles.data || []).map((r) => [r.id, r.role])),
    [roles.data],
  );
  const suspensionOf = useMemo(
    () => new Map((suspensions.data || []).map((s) => [s.id, s])),
    [suspensions.data],
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (members.data || [])
      .filter((m) => !term || (m.username || "").toLowerCase().includes(term) || m.id === search.trim())
      .filter((m) =>
        filter === "staff"
          ? roleOf.has(m.id)
          : filter === "suspended"
            ? suspensionOf.has(m.id)
            : true,
      )
      .sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0),
      );
  }, [members.data, search, filter, roleOf, suspensionOf]);

  async function run(key: string, action: () => Promise<void>, done: string) {
    setBusy(key);
    try {
      await action();
      toast({ title: done });
    } catch {
      toast({
        variant: "destructive",
        title: "That action could not be completed",
        description: "You may not have permission for it.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search members"
            className="pl-9"
            placeholder="Search by username or paste a user ID"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="staff">Staff</TabsTrigger>
            <TabsTrigger value="suspended">Suspended</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {members.isLoading ? (
        <p role="status">Loading members…</p>
      ) : members.error ? (
        <p role="alert" className="text-destructive">Members are unavailable.</p>
      ) : !visible.length ? (
        <EmptyState>No members match.</EmptyState>
      ) : (
        <ul className="divide-y rounded-3xl border bg-card">
          {visible.map((member) => {
            const role = roleOf.get(member.id);
            const suspension = suspensionOf.get(member.id);
            const isSelf = member.id === user?.uid;
            return (
              <li
                key={member.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Author userId={member.id} />
                    {role && <RoleBadge role={role} />}
                    {suspension && <Badge variant="destructive">Suspended</Badge>}
                    {isSelf && <Badge variant="outline">You</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Joined {timeAgo(member.createdAt)}
                    {suspension?.reason && ` · Suspended: ${suspension.reason}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!role && !isSelf &&
                    (suspension ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!!busy}
                        onClick={() =>
                          run(
                            member.id,
                            () => unsuspendUser(db, user!.uid, member.id),
                            "Suspension lifted",
                          )
                        }
                      >
                        <UserCheck className="size-4" /> Lift suspension
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-destructive text-destructive hover:bg-destructive/10"
                        disabled={!!busy}
                        onClick={() => {
                          setReason("");
                          setSuspending(member);
                        }}
                      >
                        <ShieldOff className="size-4" /> Suspend
                      </Button>
                    ))}
                  {isSuperadmin && !isSelf && role !== "superadmin" && (
                    role === "admin" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!!busy}
                        onClick={() =>
                          run(
                            member.id,
                            () => revokeAdmin(db, user!.uid, member.id),
                            "Admin role removed",
                          )
                        }
                      >
                        <ShieldCheck className="size-4" /> Remove admin
                      </Button>
                    ) : (
                      !suspension && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!!busy}
                          onClick={() =>
                            run(
                              member.id,
                              () => grantAdmin(db, user!.uid, member.id),
                              "Member is now an admin",
                            )
                          }
                        >
                          <ShieldPlus className="size-4" /> Make admin
                        </Button>
                      )
                    )
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {members.data?.length === 1000 && (
        <p className="text-xs text-muted-foreground">
          Showing the first 1,000 members.
        </p>
      )}

      <Dialog
        open={!!suspending}
        onOpenChange={(open) => !open && setSuspending(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspend {suspending?.username || "this member"}?</DialogTitle>
            <DialogDescription>
              They will still be able to browse, but cannot post, comment or
              write reviews until the suspension is lifted.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Suspension reason"
            maxLength={500}
            placeholder="Reason (shown to the member)"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSuspending(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!reason.trim() || !!busy}
              onClick={async () => {
                const target = suspending;
                if (!target) return;
                await run(
                  target.id,
                  () => suspendUser(db, user!.uid, target.id, reason),
                  "Member suspended",
                );
                setSuspending(null);
              }}
            >
              Suspend
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
