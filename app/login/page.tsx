import * as React from "react";
import type { Metadata } from "next";
import { Loader2 } from "lucide-react";
import { LoginView } from "@/components/auth/LoginView";
import { clampDescription } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Sign in",
  description: clampDescription(
    "Sign in to Balu Tools with Google to sync favourites, AI credits, settings, and optional Workspace tools across devices.",
  ),
  alternates: { canonical: "/login" },
  robots: { index: false, follow: true },
};

function LoginFallback() {
  return (
    <section className="mx-auto flex min-h-[calc(100dvh-10rem)] w-full max-w-[1400px] items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex w-full max-w-[440px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-12 text-center">
        <Loader2 className="size-5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
        <p className="text-sm text-[var(--text-muted)]">Loading sign-in…</p>
      </div>
    </section>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense fallback={<LoginFallback />}>
      <LoginView />
    </React.Suspense>
  );
}
