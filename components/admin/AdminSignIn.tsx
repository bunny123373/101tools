"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";

/**
 * Admin sign-in form.
 *
 * The password is sent to /api/admin/session for constant-time verification and
 * exchanged for a signed httpOnly cookie. It is never persisted in browser storage
 * or logged.
 */
export function AdminSignIn() {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || !password) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-requested-with": "fetch",
        },
        body: JSON.stringify({ password }),
      });
      const payload = (await response.json()) as { ok: boolean; error?: { message: string } };

      if (!response.ok || !payload.ok) {
        setError(payload.error?.message ?? "That password was not accepted.");
        setPassword("");
        return;
      }

      setPassword("");
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
        <Field
          label="Admin password"
          error={error}
          hint="Uses ADMIN_PASSWORD from your .env file (or ADMIN_SECRET / AUTH_SECRET)."
        >
          {({ id, describedBy, invalid }) => (
            <div className="relative">
              <Input
                id={id}
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                autoFocus
                required
                invalid={invalid}
                aria-describedby={describedBy}
                disabled={loading}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </Field>

        <Button
          type="submit"
          variant="primary"
          className="mt-4 w-full"
          loading={loading}
          disabled={!password}
        >
          <KeyRound className="size-4" aria-hidden="true" />
          Sign in
        </Button>
      </div>

      <p className="flex items-start gap-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        There is no default password. Set ADMIN_PASSWORD in your environment to keep /admin open.
      </p>
    </form>
  );
}
