"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2, LockKeyhole } from "lucide-react";
import { MainNav } from "@/components/layout/main-nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DemoAdminPanel } from "@/components/admin-demo/demo-panel";
import type { DemoDataset } from "@/lib/admin-demo/sample-data";

type Status = "checking" | "locked" | "unlocked" | "not-configured";

/**
 * Demonstration admin panel behind a password.
 * The password is checked by /api/admin-demo on the server; the sample data
 * is only sent after a successful login, inside an httpOnly session cookie.
 */
export default function AdminDemoPage() {
  const [status, setStatus] = useState<Status>("checking");
  const [data, setData] = useState<DemoDataset | null>(null);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/admin-demo", { cache: "no-store" })
      .then(async (response) => {
        if (!active) return;
        if (response.status === 503) return setStatus("not-configured");
        const body = await response.json().catch(() => null);
        if (response.ok && body?.data) {
          setData(body.data);
          setStatus("unlocked");
        } else setStatus("locked");
      })
      .catch(() => active && setStatus("locked"));
    return () => {
      active = false;
    };
  }, []);

  async function login(event: FormEvent) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin-demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.data) {
        setData(body.data);
        setPassword("");
        setStatus("unlocked");
      } else if (response.status === 429) {
        setError("Too many attempts. Wait a minute and try again.");
      } else if (response.status === 503) {
        setStatus("not-configured");
      } else {
        setError("Incorrect password.");
      }
    } catch {
      setError("Could not reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/admin-demo", { method: "DELETE" }).catch(() => undefined);
    setData(null);
    setStatus("locked");
  }

  return (
    <>
      <MainNav />
      <main className="md:pl-64 pb-24">
        <div className="mx-auto max-w-5xl space-y-6 p-6">
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold">Admin panel</h1>
            {status === "unlocked" && <Badge className="bg-primary text-primary-foreground hover:bg-primary">Superadmin</Badge>}
            {status === "unlocked" && <Badge variant="outline">Demo</Badge>}
          </header>

          {status === "checking" && (
            <p role="status" className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Checking access…
            </p>
          )}

          {status === "not-configured" && (
            <div className="mx-auto max-w-md space-y-2 rounded-2xl border bg-card p-8 text-center">
              <LockKeyhole className="mx-auto size-10 text-muted-foreground" />
              <h2 className="text-xl font-bold">Demo admin is not set up</h2>
              <p className="text-sm text-muted-foreground">
                Add an <code>ADMIN_DEMO_PASSWORD</code> environment variable (8+ characters) on the server, then redeploy.
              </p>
            </div>
          )}

          {status === "locked" && (
            <form onSubmit={login} className="mx-auto max-w-md space-y-5 rounded-2xl border bg-card p-8">
              <div className="space-y-2 text-center">
                <LockKeyhole className="mx-auto size-10 text-primary" />
                <h2 className="text-xl font-bold">Admin access</h2>
                <p className="text-sm text-muted-foreground">Enter the admin password to open the moderation dashboard.</p>
              </div>
              <div className="relative">
                <Input
                  aria-label="Admin password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  aria-label={show ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" className="w-full" disabled={!password || busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null} Unlock
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Checked on the server · 5 attempts per minute
              </p>
            </form>
          )}

          {status === "unlocked" && data && <DemoAdminPanel data={data} onLogout={logout} />}
        </div>
      </main>
    </>
  );
}
