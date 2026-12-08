"use client";

import * as React from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  getCachedAccessToken,
  googleProvider,
  setCachedAccessToken,
} from "@/lib/firebase/client";
import { ensureUserProfile, syncUserFavorites } from "@/lib/firebase/db";
import { getFavorites, setFavorites, STORAGE_KEYS, subscribeStore } from "@/lib/user/store";
import { toast } from "@/lib/utils/toast";

interface FirebaseContextValue {
  user: User | null;
  accessToken: string | null;
  authReady: boolean;
  isAdmin: boolean;
  signingIn: boolean;
  signIn: () => Promise<{ user: User; accessToken: string | null } | null>;
  clearAccessToken: () => void;
  logOut: () => Promise<void>;
}

const FirebaseContext = React.createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [accessToken, setAccessToken] = React.useState<string | null>(null);
  const [authReady, setAuthReady] = React.useState(false);
  const [signingIn, setSigningIn] = React.useState(false);
  const isSigningInRef = React.useRef(false);
  const syncedUidRef = React.useRef<string | null>(null);
  const lastSyncedFavKeyRef = React.useRef<string>("");

  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        const cached = getCachedAccessToken();
        if (cached) {
          setAccessToken(cached);
        } else if (!isSigningInRef.current) {
          setCachedAccessToken(null);
          setAccessToken(null);
        }
      } else {
        setCachedAccessToken(null);
        setAccessToken(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // On verified sign-in, ensure user profile exists and merge cloud + local favourites once.
  React.useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      syncedUidRef.current = null;
      return;
    }
    if (syncedUidRef.current === user.uid) return;
    syncedUidRef.current = user.uid;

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
        // Error already logged by handleFirestoreError.
      });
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

  const signIn = React.useCallback(async (): Promise<{
    user: User;
    accessToken: string | null;
  } | null> => {
    if (signingIn) return null;
    setSigningIn(true);
    isSigningInRef.current = true;
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      setCachedAccessToken(token);
      setAccessToken(token);
      toast.success(
        "Signed in",
        token
          ? `Google Drive & cloud sync active for ${result.user.email ?? "your account"}.`
          : `Cloud sync active for ${result.user.email ?? "your account"}.`,
      );
      return { user: result.user, accessToken: token };
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        toast.error("Sign-in failed", "Please allow popups and try again.");
      }
      return null;
    } finally {
      isSigningInRef.current = false;
      setSigningIn(false);
    }
  }, [signingIn]);

  const clearAccessToken = React.useCallback(() => {
    setCachedAccessToken(null);
    setAccessToken(null);
  }, []);

  const logOut = React.useCallback(async () => {
    try {
      await signOut(auth);
      setCachedAccessToken(null);
      setAccessToken(null);
      toast.info("Signed out", "Local tools and data remain available on this device.");
    } catch {
      toast.error("Sign-out failed", "Please try again.");
    }
  }, []);

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL,
  );

  const value = React.useMemo<FirebaseContextValue>(
    () => ({
      user,
      accessToken,
      authReady,
      isAdmin,
      signingIn,
      signIn,
      clearAccessToken,
      logOut,
    }),
    [user, accessToken, authReady, isAdmin, signingIn, signIn, clearAccessToken, logOut],
  );

  return (
    <FirebaseContext.Provider value={value}>
      <FirebaseErrorBoundary>{children}</FirebaseErrorBoundary>
    </FirebaseContext.Provider>
  );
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

export function useFirebase(): FirebaseContextValue {
  const ctx = React.useContext(FirebaseContext);
  if (!ctx) {
    throw new Error("useFirebase must be used inside <FirebaseProvider>");
  }
  return ctx;
}
