"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";

export interface GoogleProfileUser {
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
}

const SIZE_STYLES = {
  xs: "size-6 text-[10px]",
  sm: "size-7 text-[11px]",
  md: "size-9 text-xs",
  lg: "size-11 text-sm",
} as const;

const DOT_STYLES = {
  xs: "size-2 -bottom-0.5 -right-0.5",
  sm: "size-2 -bottom-0.5 -right-0.5",
  md: "size-2.5 bottom-0 right-0",
  lg: "size-3 bottom-0 right-0",
} as const;

function getInitials(user: GoogleProfileUser | null): string {
  const name = user?.displayName?.trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const email = user?.email?.trim();
  if (email) {
    return email.slice(0, 2).toUpperCase();
  }
  return "G";
}

/**
 * Renders the signed-in Google user's profile picture with automatic initials
 * fallback and an optional Workspace connection status indicator dot.
 */
export function GoogleProfileAvatar({
  user,
  size = "sm",
  status,
  className,
}: {
  user: GoogleProfileUser | null;
  size?: keyof typeof SIZE_STYLES;
  status?: "connected" | "paused" | "none";
  className?: string;
}) {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [user?.photoURL]);

  const photoUrl = !imgFailed && user?.photoURL ? user.photoURL : null;
  const initials = getInitials(user);

  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt={user?.displayName ? `${user.displayName} profile photo` : "Google profile photo"}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className={cn(
            "rounded-full border border-[var(--surface-line-strong)] object-cover bg-[var(--surface-card-2)]",
            SIZE_STYLES[size],
          )}
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "grid place-items-center rounded-full border border-brand-500/30 bg-brand-500/15 font-semibold tracking-tight text-brand-500",
            SIZE_STYLES[size],
          )}
        >
          {initials}
        </span>
      )}

      {status && status !== "none" ? (
        <span
          aria-hidden="true"
          className={cn(
            "absolute rounded-full ring-2 ring-[var(--surface-canvas)]",
            DOT_STYLES[size],
            status === "connected" ? "bg-emerald-500" : "bg-amber-400",
          )}
        />
      ) : null}
    </span>
  );
}
