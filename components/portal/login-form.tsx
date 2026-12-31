"use client";

import { useState } from "react";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/client";

type Mode = "password" | "magic" | "reset";
type Audience = "client" | "staff";

// supabase-js reports a request that never got a readable answer (offline, a
// blocked request, or a rate-limit reply without CORS headers) as a retryable
// fetch error whose message is the browser's own, e.g. "Failed to fetch".
function authErrorMessage(error: { name: string; message: string }): string {
  return error.name === "AuthRetryableFetchError"
    ? "We couldn't reach the sign-in service. Check your connection, wait a few minutes, then try again."
    : error.message;
}

export function LoginForm({
  redirectTo,
  audience = "client",
}: {
  redirectTo?: string;
  audience?: Audience;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<Mode>("password");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | "magic" | "reset">(null);
  const [error, setError] = useState<string | null>(null);

  const home = audience === "staff" ? "/portal/crm" : "/portal";
  const next = safeNext(redirectTo, home);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();

    if (mode === "password") {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError(
          /invalid login credentials/i.test(error.message)
            ? "Email or password is incorrect."
            : authErrorMessage(error)
        );
        setBusy(false);
        return;
      }
      // Strict doors: verify the account matches this login before proceeding.
      // Only enforce when we actually know the role — a failed/racey profile
      // read must NOT sign a valid user out. The server-side layout guards
      // (requireStaff on the CRM, the /portal employee redirect) are the real
      // boundary; this is a friendly front-door check.
      const uid = data.user?.id;
      let role: string | null = null;
      let roleKnown = false;
      if (uid) {
        const { data: prof, error: pErr } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", uid)
          .maybeSingle();
        if (!pErr && prof) {
          role = (prof.role as string | undefined) ?? null;
          roleKnown = true;
        }
      }
      const isStaff = role === "admin" || role === "employee";
      if (roleKnown && audience === "staff" && !isStaff) {
        await supabase.auth.signOut();
        setError("WRONG_DOOR_CLIENT");
        setBusy(false);
        return;
      }
      if (roleKnown && audience === "client" && isStaff) {
        await supabase.auth.signOut();
        setError("WRONG_DOOR_STAFF");
        setBusy(false);
        return;
      }
      window.location.href = next; // full nav so the server picks up the cookie
      return;
    }

    if (mode === "magic") {
      const emailRedirectTo = `${window.location.origin}/auth/confirm?next=${encodeURIComponent(next)}`;
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo, shouldCreateUser: false },
      });
      setBusy(false);
      if (error)
        setError(
          error.message.includes("Signups not allowed")
            ? "That email isn't set up for access yet. Ask Tyler for an invite."
            : authErrorMessage(error)
        );
      else setSent("magic");
      return;
    }

    // reset
    const redirect = `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/portal/account")}`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirect });
    setBusy(false);
    if (error) setError(authErrorMessage(error));
    else setSent("reset");
  }

  const field = "field min-h-12 w-full px-4 text-base";
  const labelCls = "field-label";

  if (sent) {
    return (
      <div className="rounded-md border border-brand-200 bg-brand-50/60 p-6 text-center">
        <p className="text-base font-semibold text-ink">Check your email</p>
        <p className="mt-2 text-sm text-muted">
          {sent === "reset"
            ? "We sent a password-reset link to "
            : "We sent a secure sign-in link to "}
          <span className="font-medium text-ink">{email}</span>. Open it in this
          browser to continue.
        </p>
      </div>
    );
  }

  const title =
    mode === "reset" ? "Reset your password" : null;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {title ? (
        <p className="text-sm text-muted">
          Enter your email and we&apos;ll send a link to set a new password.
        </p>
      ) : null}

      <div>
        <label htmlFor="email" className={labelCls}>
          Work email
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
          className={field}
        />
      </div>

      {mode === "password" && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-sm font-medium text-ink">
              Password
            </label>
            <button
              type="button"
              onClick={() => {
                setMode("reset");
                setError(null);
              }}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              Forgot password?
            </button>
          </div>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className={field}
          />
        </div>
      )}

      {error === "WRONG_DOOR_STAFF" ? (
        <p className="text-sm text-loss">
          That&apos;s a GBTN staff account.{" "}
          <a href="/team" className="font-semibold underline">
            Use the team login
          </a>
        </p>
      ) : error === "WRONG_DOOR_CLIENT" ? (
        <p className="text-sm text-loss">
          That account isn&apos;t GBTN staff.{" "}
          <a href="/login" className="font-semibold underline">
            Use the client login
          </a>
        </p>
      ) : error ? (
        <p className="text-sm text-loss">{error}</p>
      ) : null}

      <button
        type="submit"
        disabled={busy}
        className="btn btn-primary min-h-12 w-full text-base"
      >
        {busy
          ? "Working…"
          : mode === "password"
            ? "Sign in"
            : mode === "magic"
              ? "Email me a sign-in link"
              : "Send reset link"}
      </button>

      <div className="text-center">
        {mode === "reset" ? (
          <button
            type="button"
            onClick={() => {
              setMode("password");
              setError(null);
            }}
            className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline"
          >
            Back to sign in
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMode((m) => (m === "password" ? "magic" : "password"));
              setError(null);
            }}
            className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline"
          >
            {mode === "password"
              ? "Email me a sign-in link instead"
              : "Sign in with a password instead"}
          </button>
        )}
      </div>

      <p className="text-center text-xs text-caption">
        Access is invite-only. Use the credentials Tyler set you up with.
      </p>
    </form>
  );
}
