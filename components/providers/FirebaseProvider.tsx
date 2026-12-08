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
  getCachedGmailAccessToken,
  googleAuthProvider,
  googleDriveProvider,
  googleGmailProvider,
  setCachedAccessToken,
  setCachedGmailAccessToken,
} from "@/lib/firebase/client";
import { ensureUserProfile, syncUserFavorites } from "@/lib/firebase/db";
import { getFavorites, setFavorites, STORAGE_KEYS, subscribeStore } from "@/lib/user/store";
import { toast } from "@/lib/utils/toast";

interface SignInOptions {
  withDrive?: boolean;
  withGmail?: boolean;
}

interface FirebaseContextValue {
  user: User | null;
  accessToken: string | null;
  gmailAccessToken: string | null;
  authReady: boolean;
  isAdmin: boolean;
  signingIn: boolean;
  signIn: (options?: SignInOptions) => Promise<{ user: User; accessToken: string | null } | null>;
  clearAccessToken: () => void;
  clearGmailAccessToken: () => void;
  logOut: () => Promise<void>;
}

const FirebaseContext = React.createContext<FirebaseContextValue | null>(null);

function describeAuthError(error: unknown): { silent?: boolean; title: string; detail: string } {
  const code = (error as { code?: string })?.code ?? "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return { silent: true, title: "", detail: "" };
  }
  if (code === "auth/popup-blocked") {
    return {
      title: "Popup blocked",
      detail: "Please allow popups for this site in your browser settings and try again.",
    };
  }
  if (code === "auth/unauthorized-domain") {
    const host = typeof window !== "undefined" ? window.location.hostname : "this domain";
    return {
      title: "Domain not authorized",
      detail: `Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`,
    };
  }
  if (code === "auth/operation-not-allowed") {
    return {
      title: "Google Sign-In disabled",
      detail: "Enable Google as a sign-in provider in Firebase Authentication.",
    };
  }
  if (code === "auth/network-request-failed") {
    return {
      title: "Network error",
      detail: "Could not reach Google Sign-In. Check your connection and try again.",
    };
  }
  return {
    title: "Sign-in failed",
    detail: code
      ? `Google sign-in could not complete (${code}). Please try again.`
      : "Please allow popups and try again.",
  };
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [accessToken, setAccessToken] = React.useState<string | null>(null);
  const [gmailAccessToken, setGmailAccessToken] = React.useState<string | null>(null);
  const [authReady, setAuthReady] = React.useState(false);
  const [signingIn, setSigningIn] = React.useState(false);
  const isSigningInRef = React.useRef(false);
  const syncedUidRef = React.useRef<string | null>(null);
  const lastSyncedFavKeyRef = React.useRef<string>("");

  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        const cachedDrive = getCachedAccessToken();
        const cachedGmail = getCachedGmailAccessToken();
        if (cachedDrive) {
          setAccessToken(cachedDrive);
        } else if (!isSigningInRef.current) {
          setCachedAccessToken(null);
          setAccessToken(null);
        }
        if (cachedGmail) {
          setGmailAccessToken(cachedGmail);
        } else if (!isSigningInRef.current) {
          setCachedGmailAccessToken(null);
          setGmailAccessToken(null);
        }
      } else {
        setCachedAccessToken(null);
        setAccessToken(null);
        setCachedGmailAccessToken(null);
        setGmailAccessToken(null);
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

  const signIn = React.useCallback(
    async (
      options?: SignInOptions,
    ): Promise<{
      user: User;
      accessToken: string | null;
    } | null> => {
      if (signingIn) return null;
      setSigningIn(true);
      isSigningInRef.current = true;
      const provider = options?.withGmail
        ? googleGmailProvider
        : options?.withDrive
          ? googleDriveProvider
          : googleAuthProvider;
      try {
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const token =
          options?.withDrive || options?.withGmail ? (credential?.accessToken ?? null) : null;
        if (options?.withDrive && token) {
          setCachedAccessToken(token);
          setAccessToken(token);
        }
        if (options?.withGmail && token) {
          setCachedGmailAccessToken(token);
          setGmailAccessToken(token);
        }
        toast.success(
          "Signed in",
          options?.withGmail && token
            ? `Gmail connected for ${result.user.email ?? "your account"}.`
            : options?.withDrive && token
              ? `Google Drive & cloud sync active for ${result.user.email ?? "your account"}.`
              : `Signed in as ${result.user.email ?? "your Google account"}.`,
        );
        return { user: result.user, accessToken: token };
      } catch (error) {
        console.error("Google Sign-In error:", error);
        const described = describeAuthError(error);
        if (!described.silent) {
          toast.error(described.title, described.detail);
        }
        return null;
      } finally {
        isSigningInRef.current = false;
        setSigningIn(false);
      }
    },
    [signingIn],
  );

  const clearAccessToken = React.useCallback(() => {
    setCachedAccessToken(null);
    setAccessToken(null);
  }, []);

  const clearGmailAccessToken = React.useCallback(() => {
    setCachedGmailAccessToken(null);
    setGmailAccessToken(null);
  }, []);

  const logOut = React.useCallback(async () => {
    try {
      await signOut(auth);
      setCachedAccessToken(null);
      setAccessToken(null);
      setCachedGmailAccessToken(null);
      setGmailAccessToken(null);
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
      gmailAccessToken,
      authReady,
      isAdmin,
      signingIn,
      signIn,
      clearAccessToken,
      clearGmailAccessToken,
      logOut,
    }),
    [
      user,
      accessToken,
      gmailAccessToken,
      authReady,
      isAdmin,
      signingIn,
      signIn,
      clearAccessToken,
      clearGmailAccessToken,
      logOut,
    ],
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
