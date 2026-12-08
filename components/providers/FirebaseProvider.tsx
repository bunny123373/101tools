"use client";

import * as React from "react";
import { ensureUserProfile, syncUserFavorites } from "@/lib/firebase/db";
import { getFavorites, setFavorites, STORAGE_KEYS, subscribeStore } from "@/lib/user/store";
import { useAuth, type AuthContextValue } from "./AuthProvider";

/**
 * Coordinates Firestore user profile bootstrap, debounced favourite cloud sync,
 * and error boundaries on top of the shared `AuthProvider` session.
 */
export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const syncedUidRef = React.useRef<string | null>(null);
  const lastSyncedFavKeyRef = React.useRef<string>("");

  // On verified sign-in, ensure user profile exists and merge cloud + local favourites once,
  // and re-sync automatically if the browser transitions from offline back to online.
  React.useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      syncedUidRef.current = null;
      return;
    }

    const syncProfile = () => {
      const localEntries = getFavorites();
      const localIds = localEntries.map((entry) => entry.toolId);

      void ensureUserProfile(user, localIds)
        .then((mergedIds) => {
          const mergedKey = mergedIds.join(",");
          lastSyncedFavKeyRef.current = mergedKey;
          const localKey = localIds.join(",");
          if (mergedKey !== localKey) {
            const existingMap = new Map(localEntries.map((entry) => [entry.toolId, entry.addedAt]));
            const now = Date.now();
            setFavorites(
              mergedIds.map((toolId) => ({
                toolId,
                addedAt: existingMap.get(toolId) ?? now,
              })),
            );
          }
        })
        .catch(() => {
          // Non-offline errors are already logged by handleFirestoreError.
        });
    };

    if (syncedUidRef.current !== user.uid) {
      syncedUidRef.current = user.uid;
      syncProfile();
    }

    window.addEventListener("online", syncProfile);
    return () => {
      window.removeEventListener("online", syncProfile);
    };
  }, [authReady, user]);

  // Debounced (>= 1s) sync of local favourite changes to Firestore while signed in.
  React.useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeStore(STORAGE_KEYS.favorites, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const ids = getFavorites().map((entry) => entry.toolId);
        const key = ids.join(",");
        if (key === lastSyncedFavKeyRef.current) return;
        lastSyncedFavKeyRef.current = key;
        void syncUserFavorites(user, ids).catch(() => {
          // Error already logged by handleFirestoreError.
        });
      }, 1200);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [authReady, user]);

  return <FirebaseErrorBoundary>{children}</FirebaseErrorBoundary>;
}

class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { errorMessage: string | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { errorMessage: null };
  }

  static getDerivedStateFromError(error: unknown): { errorMessage: string } {
    if (error instanceof Error) {
      try {
        const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
        if (parsed && typeof parsed.error === "string") {
          return {
            errorMessage: `Database request failed (${parsed.operationType ?? "operation"}): ${parsed.error}`,
          };
        }
      } catch {
        // Non-JSON error
      }
      return { errorMessage: error.message || "An unexpected error occurred." };
    }
    return { errorMessage: "An unexpected error occurred." };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 text-center">
          <h2 className="text-base font-semibold text-[var(--text-ink)]">Something went wrong</h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ errorMessage: null })}
            className="mt-5 inline-flex h-10 items-center justify-center rounded-lg bg-brand-500 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-600"
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/** Backwards-compatible alias delegating to the shared `AuthProvider` context. */
export function useFirebase(): AuthContextValue {
  return useAuth();
}
