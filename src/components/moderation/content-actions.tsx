"use client";

import { useState } from "react";
import { Flag, MoreHorizontal, ShieldAlert, Trash2 } from "lucide-react";
import { useFirestore, useUser } from "@/firebase";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useRequireAuthentication } from "@/components/auth-required";
import { useStaffRole } from "@/hooks/use-moderation";
import { useToast } from "@/hooks/use-toast";
import {
  AlreadyReportedError,
  REPORT_REASONS,
  TARGET_LABELS,
  removeContentDirectly,
  submitReport,
  type ReportReason,
  type ReportTarget,
} from "@/lib/moderation";

/**
 * The "…" menu on posts, comments, replies, reviews and profiles.
 * Members see "Report"; staff additionally see "Remove" (for content).
 * Owners already have their own delete controls, so they see nothing here.
 */
export function ContentActions({
  target,
  className,
  onRemoved,
}: {
  target: ReportTarget;
  className?: string;
  onRemoved?: () => void;
}) {
  const { user } = useUser();
  const db = useFirestore();
  const { isStaff } = useStaffRole();
  const { toast } = useToast();
  const requireAuthentication = useRequireAuthentication();
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const isOwner = user?.uid === target.ownerId;
  const canRemove = isStaff && !isOwner && target.type !== "user";
  if (isOwner) return null;
  const label = TARGET_LABELS[target.type].toLowerCase();

  async function remove() {
    if (!user) return;
    setBusy(true);
    try {
      await removeContentDirectly(db, user.uid, target.path, target.ownerId);
      toast({ title: `The ${label} was removed` });
      setConfirmRemove(false);
      onRemoved?.();
    } catch {
      toast({ variant: "destructive", title: `Could not remove the ${label}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={className ?? "size-8 rounded-full"}
            aria-label={`More options for this ${label}`}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              if (requireAuthentication()) setReportOpen(true);
            }}
          >
            <Flag className="size-4" /> Report {label}
          </DropdownMenuItem>
          {canRemove && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => setConfirmRemove(true)}
              >
                <Trash2 className="size-4" /> Remove (moderator)
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        target={target}
      />
      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="size-5 text-destructive" /> Remove this{" "}
              {label}?
            </DialogTitle>
            <DialogDescription>
              It will be deleted for everyone. This action is recorded in the
              audit log.
            </DialogDescription>
          </DialogHeader>
          {target.preview && (
            <p className="rounded-xl bg-secondary p-3 text-sm line-clamp-4">
              {target.preview}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmRemove(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={busy} onClick={remove}>
              {busy ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ReportDialog({
  open,
  onOpenChange,
  target,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: ReportTarget;
}) {
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const label = TARGET_LABELS[target.type].toLowerCase();

  async function submit() {
    if (!user || !reason || busy) return;
    if (reason === "other" && !details.trim()) {
      toast({ title: "Please describe the problem." });
      return;
    }
    setBusy(true);
    try {
      await submitReport(db, user.uid, target, reason, details);
      toast({
        title: "Thanks for letting us know",
        description: "Our moderators will review this report.",
      });
      onOpenChange(false);
      setReason("");
      setDetails("");
    } catch (error) {
      toast({
        variant: error instanceof AlreadyReportedError ? "default" : "destructive",
        title:
          error instanceof AlreadyReportedError
            ? "You already reported this"
            : "Your report could not be sent. Please try again.",
      });
      if (error instanceof AlreadyReportedError) onOpenChange(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Report this {label}</DialogTitle>
          <DialogDescription>
            Reports are private. The member will not see who reported them.
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          value={reason}
          onValueChange={(value) => setReason(value as ReportReason)}
          className="gap-2"
        >
          {(Object.keys(REPORT_REASONS) as ReportReason[]).map((key) => (
            <Label
              key={key}
              htmlFor={`reason-${key}`}
              className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 font-normal has-[:checked]:border-primary has-[:checked]:bg-primary/5"
            >
              <RadioGroupItem id={`reason-${key}`} value={key} />
              {REPORT_REASONS[key]}
            </Label>
          ))}
        </RadioGroup>
        <div className="space-y-2">
          <Label htmlFor="report-details">
            Details {reason === "other" ? "(required)" : "(optional)"}
          </Label>
          <Textarea
            id="report-details"
            maxLength={500}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            placeholder="Anything that helps moderators understand the problem"
          />
          <p className="text-right text-xs text-muted-foreground">
            {details.length}/500
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!reason || busy} onClick={submit}>
            {busy ? "Sending…" : "Send report"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
