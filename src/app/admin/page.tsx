"use client";

import { useState } from "react";
import Link from "next/link";
import { BarChart3, Flag, LayoutDashboard, ScrollText, ShieldAlert, Users } from "lucide-react";
import { useUser } from "@/firebase";
import { MainNav } from "@/components/layout/main-nav";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminOverview } from "@/components/admin/overview";
import { ReportsQueue } from "@/components/admin/reports-queue";
import { MembersPanel } from "@/components/admin/members";
import { AuditLog } from "@/components/admin/audit-log";
import { AdminAnalytics } from "@/components/admin/analytics";
import { RoleBadge } from "@/components/admin/shared";
import { useStaffRole } from "@/hooks/use-moderation";

type Section = "overview" | "analytics" | "reports" | "members" | "audit";

export default function AdminPage() {
  const { user, isUserLoading } = useUser();
  const { role, isSuperadmin, isLoading } = useStaffRole();
  const [section, setSection] = useState<Section>("overview");

  // This page only hides the UI. The Firestore rules independently refuse
  // every admin read and write from non-staff accounts.
  let body: React.ReactNode;
  if (isUserLoading || isLoading) {
    body = <p role="status">Checking your access…</p>;
  } else if (!user || !role) {
    body = (
      <div className="mx-auto max-w-md space-y-4 rounded-2xl border bg-card p-8 text-center">
        <ShieldAlert className="mx-auto size-10 text-muted-foreground" />
        <h1 className="text-2xl font-bold">Moderators only</h1>
        <p className="text-muted-foreground">
          {user
            ? "Your account doesn't have admin access."
            : "Sign in with a moderator account to continue."}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href={user ? "/feed" : "/auth/login"}>
              {user ? "Back to feed" : "Sign in"}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin-demo">Open the demo admin panel</Link>
          </Button>
        </div>
      </div>
    );
  } else {
    body = (
      <Tabs
        value={section}
        onValueChange={(value) => setSection(value as Section)}
        className="space-y-6"
      >
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="overview" className="gap-2">
            <LayoutDashboard className="size-4" /> Overview
          </TabsTrigger>
          <TabsTrigger value="analytics" className="gap-2">
            <BarChart3 className="size-4" /> Analytics
          </TabsTrigger>
          <TabsTrigger value="reports" className="gap-2">
            <Flag className="size-4" /> Reports
          </TabsTrigger>
          <TabsTrigger value="members" className="gap-2">
            <Users className="size-4" /> Members
          </TabsTrigger>
          {isSuperadmin && (
            <TabsTrigger value="audit" className="gap-2">
              <ScrollText className="size-4" /> Audit log
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="overview">
          <AdminOverview onOpenReports={() => setSection("reports")} />
        </TabsContent>
        <TabsContent value="analytics">
          <AdminAnalytics />
        </TabsContent>
        <TabsContent value="reports">
          <ReportsQueue />
        </TabsContent>
        <TabsContent value="members">
          <MembersPanel isSuperadmin={isSuperadmin} />
        </TabsContent>
        {isSuperadmin && (
          <TabsContent value="audit">
            <AuditLog />
          </TabsContent>
        )}
      </Tabs>
    );
  }

  return (
    <>
      <MainNav />
      <main className="md:pl-64 pb-24">
        <div className="mx-auto max-w-5xl space-y-6 p-6">
          {role && (
            <header className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold">Admin panel</h1>
              <RoleBadge role={role} />
            </header>
          )}
          {body}
        </div>
      </main>
    </>
  );
}
