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
  createGoogleBasicProvider,
  createGoogleWorkspaceProvider,
  ensureAuthPersistence,
  getCachedAccessToken,
  getCachedAccessTokenExpiresAt,
  setCachedAccessToken,
} from "@/lib/firebase/client";
import { LogOut } from "lucide-react";
import { toast } from "@/lib/utils/toast";
import { Modal } from "@/components/ui/modal";
import { GoogleProfileAvatar } from "@/components/layout/GoogleProfileAvatar";

export interface SignInOptions {
  /** Explicitly request Google Workspace OAuth scopes (Drive, Gmail, Docs, Calendar). */
  withWorkspace?: boolean;
  withDrive?: boolean;
  withGmail?: boolean;
  withDocs?: boolean;
  /** Suppress the default success toast when the caller shows its own feedback. */
  silent?: boolean;
  /** Force Google's account picker so the user can switch to a different Google account. */
  forceAccountPicker?: boolean;
}

export interface SignInResult {
  user: User;
  accessToken: string | null;
}

export interface ConnectedServices {
  drive: boolean;
  gmail: boolean;
  docs: boolean;
  calendar: boolean;
  cloudSync: boolean;
}

export interface AuthorizedFetchOptions extends RequestInit {
  /** Also clear the cached Workspace token on HTTP 403 responses (e.g. revoked scopes). */
  invalidateOnForbidden?: boolean;
  /** Custom label for the session-expired toast (e.g. "Google Drive", "Gmail", "Google Docs"). */
  serviceLabel?: string;
}

export interface AuthContextValue {
  /** Persisted Firebase Google user identity across routes and reloads. */
  user: User | null;
  /** True once the initial Firebase auth state check has completed. */
  authReady: boolean;
  /** True when the user has an active persisted Google login. */
  isAuthenticated: boolean;
  /** True when the verified user matches the bootstrapped admin account. */
  isAdmin: boolean;
  /** True while a Google Sign-In popup flow is in progress. */
  signingIn: boolean;
  /** Unified in-memory Google Workspace OAuth access token (Drive, Gmail, Docs). */
  accessToken: string | null;
  /** Unified alias to `accessToken` for Gmail consumers. */
  gmailAccessToken: string | null;
  /** Timestamp (ms) when the current in-memory Workspace token should be refreshed. */
  tokenExpiresAt: number | null;
  /** True when both Firebase user and an active Workspace access token are present. */
  workspaceConnected: boolean;
  /** True when Firebase login persisted across a reload, requiring a 1-tap Workspace refresh. */
  needsWorkspaceReconnect: boolean;
  /** Live availability across connected services from the single sign-in session. */
  connectedServices: ConnectedServices;
  /** Single-click unified Google sign-in activating Drive, Gmail, Docs, and Cloud Sync. */
  signIn: (options?: SignInOptions) => Promise<SignInResult | null>;
  /** Returns the active Workspace token or initiates unified sign-in once if needed. */
  ensureWorkspaceAccess: () => Promise<string | null>;
  /** Fetch helper that injects the shared Bearer token and uniformly handles 401 expiration. */
  authorizedFetch: (
    input: RequestInfo | URL,
    options?: AuthorizedFetchOptions,
  ) => Promise<Response>;
  /** Clears the shared in-memory Workspace token across all services. */
  clearAccessToken: () => void;
  /** Unified alias to `clearAccessToken`. */
  clearGmailAccessToken: () => void;
  /** Signs out across Firebase, all Workspace services, and other open tabs. */
  logOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

const AUTH_BROADCAST_CHANNEL = "balu-tools-auth-sync";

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

/**
 * Shared authentication state provider mounted at the root layout.
 *
 * Persists the user's Google login identity via Firebase Auth across `/drive`,
 * `/gmail`, and all tool interfaces, while keeping the unified Google Workspace
 * OAuth access token strictly in memory so one sign-in powers Drive, Gmail,
 * Docs, and cloud sync without repeated sign-in prompts during navigation.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [accessToken, setAccessToken] = React.useState<string | null>(() => getCachedAccessToken());
  const [tokenExpiresAt, setTokenExpiresAt] = React.useState<number | null>(() =>
    getCachedAccessTokenExpiresAt(),
  );
  const [authReady, setAuthReady] = React.useState(false);
  const [signingIn, setSigningIn] = React.useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  const isSigningInRef = React.useRef(false);
  const signInPromiseRef = React.useRef<Promise<SignInResult | null> | null>(null);
  const logoutResolverRef = React.useRef<(() => void) | null>(null);
  const lastExpiryToastAtRef = React.useRef(0);
  const channelRef = React.useRef<BroadcastChannel | null>(null);
  const currentUidRef = React.useRef<string | null>(null);

  const clearTokenState = React.useCallback(() => {
    setCachedAccessToken(null);
    setAccessToken(null);
    setTokenExpiresAt(null);
  }, []);

  const applySyncedToken = React.useCallback((token: string, expiresAt: number) => {
    const remainingMs = expiresAt - Date.now();
    if (remainingMs <= 1000) return false;
    setCachedAccessToken(token, remainingMs);
    setAccessToken(token);
    setTokenExpiresAt(expiresAt);
    return true;
  }, []);

  // Synchronize auth state and active in-memory Workspace tokens across same-origin
  // open tabs via BroadcastChannel (purely in memory — never written to localStorage/sessionStorage).
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    channelRef.current = channel;
    channel.onmessage = (
      event: MessageEvent<
        | { type?: "signed-out" }
        | { type?: "request-workspace-sync"; uid?: unknown }
        | { type?: "workspace-sync"; uid?: unknown; token?: unknown; expiresAt?: unknown }
      >,
    ) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "signed-out") {
        clearTokenState();
        return;
      }

      if (msg.type === "request-workspace-sync" && typeof msg.uid === "string") {
        const activeUid = currentUidRef.current;
        const activeToken = getCachedAccessToken();
        const activeExpiresAt = getCachedAccessTokenExpiresAt();
        if (activeUid && activeUid === msg.uid && activeToken && activeExpiresAt) {
          channel.postMessage({
            type: "workspace-sync",
            uid: activeUid,
            token: activeToken,
            expiresAt: activeExpiresAt,
          });
        }
        return;
      }

      if (
        msg.type === "workspace-sync" &&
        typeof msg.uid === "string" &&
        typeof msg.token === "string" &&
        msg.token.length >= 10 &&
        typeof msg.expiresAt === "number" &&
        Number.isFinite(msg.expiresAt)
      ) {
        if (currentUidRef.current && currentUidRef.current === msg.uid) {
          applySyncedToken(msg.token, msg.expiresAt);
        }
      }
    };

    if (currentUidRef.current && !getCachedAccessToken()) {
      channel.postMessage({ type: "request-workspace-sync", uid: currentUidRef.current });
    }

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [applySyncedToken, clearTokenState]);

  // Subscribe to Firebase Auth state (persisted across reloads and routes by Firebase Auth).
  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      const prevUid = currentUidRef.current;
      const nextUid = nextUser?.uid ?? null;
      currentUidRef.current = nextUid;
      setUser(nextUser);

      if (nextUser) {
        // Switching directly between Google accounts must never reuse the prior user's token.
        if (prevUid && prevUid !== nextUser.uid && !isSigningInRef.current) {
          clearTokenState();
        }
        const cached = getCachedAccessToken();
        if (cached) {
          setAccessToken(cached);
          setTokenExpiresAt(getCachedAccessTokenExpiresAt());
        } else if (!isSigningInRef.current) {
          clearTokenState();
          // Ask any other open same-origin tab if it holds a live in-memory token for this user.
          channelRef.current?.postMessage({
            type: "request-workspace-sync",
            uid: nextUser.uid,
          });
        }
      } else {
        clearTokenState();
      }
      setAuthReady(true);
    });

    return unsubscribe;
  }, [clearTokenState]);

  // Automatically invalidate the in-memory Workspace token when its ~55m TTL elapses.
  React.useEffect(() => {
    if (!accessToken || !tokenExpiresAt) return;
    const remaining = tokenExpiresAt - Date.now();
    if (remaining <= 0) {
      clearTokenState();
      return;
    }
    const timer = setTimeout(() => {
      clearTokenState();
    }, remaining);
    return () => clearTimeout(timer);
  }, [accessToken, tokenExpiresAt, clearTokenState]);

  const signIn = React.useCallback(
    async (options?: SignInOptions): Promise<SignInResult | null> => {
      // Deduplicate concurrent sign-in requests from multiple mounted components.
      if (signInPromiseRef.current) {
        return signInPromiseRef.current;
      }

      const promise = (async (): Promise<SignInResult | null> => {
        setSigningIn(true);
        isSigningInRef.current = true;
        try {
          await ensureAuthPersistence();
          const wantsWorkspace = Boolean(
            options?.withWorkspace || options?.withDrive || options?.withGmail || options?.withDocs,
          );
          const loginHint = options?.forceAccountPicker ? null : (auth.currentUser?.email ?? null);
          const provider = wantsWorkspace
            ? createGoogleWorkspaceProvider(loginHint)
            : createGoogleBasicProvider(loginHint);
          const result = await signInWithPopup(auth, provider);
          const credential = GoogleAuthProvider.credentialFromResult(result);
          const token = wantsWorkspace ? (credential?.accessToken ?? null) : null;

          currentUidRef.current = result.user.uid;
          setUser(result.user);
          if (token) {
            setCachedAccessToken(token);
            const expiresAt = getCachedAccessTokenExpiresAt();
            setAccessToken(token);
            setTokenExpiresAt(expiresAt);
            if (expiresAt) {
              channelRef.current?.postMessage({
                type: "workspace-sync",
                uid: result.user.uid,
                token,
                expiresAt,
              });
            }
          }

          if (!options?.silent) {
            toast.success(
              "Signed in",
              token
                ? `Connected Drive, Gmail, Calendar & Docs for ${result.user.email ?? "your account"}.`
                : `Signed in as ${result.user.email ?? "your Google account"}.`,
            );
          }

          return { user: result.user, accessToken: token };
        } catch (error) {
          const described = describeAuthError(error);
          if (!described.silent) {
            console.error("Google Sign-In error:", error);
            toast.error(described.title, described.detail);
          }
          return null;
        } finally {
          isSigningInRef.current = false;
          signInPromiseRef.current = null;
          setSigningIn(false);
        }
      })();

      signInPromiseRef.current = promise;
      return promise;
    },
    [],
  );

  const ensureWorkspaceAccess = React.useCallback(async (): Promise<string | null> => {
    const activeToken = getCachedAccessToken();
    if (activeToken) {
      if (activeToken !== accessToken) {
        setAccessToken(activeToken);
        setTokenExpiresAt(getCachedAccessTokenExpiresAt());
      }
      return activeToken;
    }
    const result = await signIn({ withWorkspace: true });
    return result?.accessToken ?? null;
  }, [accessToken, signIn]);

  const notifySessionExpired = React.useCallback((serviceLabel?: string) => {
    const now = Date.now();
    if (now - lastExpiryToastAtRef.current < 4000) return;
    lastExpiryToastAtRef.current = now;
    toast.info(
      "Google session expired",
      serviceLabel
        ? `Continue with Google once to refresh access to ${serviceLabel} and your connected services.`
        : "Continue with Google once to refresh access to Drive, Gmail, Calendar, and Docs.",
    );
  }, []);

  const authorizedFetch = React.useCallback(
    async (input: RequestInfo | URL, options?: AuthorizedFetchOptions): Promise<Response> => {
      const token = getCachedAccessToken();
      const { invalidateOnForbidden: _invalidateOnForbidden, serviceLabel, headers, ...rest } =
        options ?? {};

      const mergedHeaders = new Headers(headers);
      if (token && !mergedHeaders.has("Authorization")) {
        mergedHeaders.set("Authorization", `Bearer ${token}`);
      }

      const response = await fetch(input, {
        ...rest,
        headers: mergedHeaders,
      });

      // Only clear the unified Workspace token on HTTP 401 (expired/invalid credentials).
      // HTTP 403 can reflect a single file ACL, missing optional scope, read-only resource,
      // or per-service API limit — keep all other connected services active.
      if (response.status === 401) {
        clearTokenState();
        notifySessionExpired(serviceLabel);
      }

      return response;
    },
    [clearTokenState, notifySessionExpired],
  );

  const performSignOut = React.useCallback(async () => {
    setSigningOut(true);
    try {
      await signOut(auth);
      clearTokenState();
      channelRef.current?.postMessage({ type: "signed-out" });
      toast.info("Signed out", "Disconnected Google Drive, Gmail, Calendar, Docs, and cloud sync.");
    } catch {
      toast.error("Sign-out failed", "Please try again.");
    } finally {
      setSigningOut(false);
      setLogoutConfirmOpen(false);
      logoutResolverRef.current?.();
      logoutResolverRef.current = null;
    }
  }, [clearTokenState]);

  const cancelSignOut = React.useCallback(() => {
    if (signingOut) return;
    setLogoutConfirmOpen(false);
    logoutResolverRef.current?.();
    logoutResolverRef.current = null;
  }, [signingOut]);

  const logOut = React.useCallback(async () => {
    if (!auth.currentUser) {
      clearTokenState();
      return;
    }
    return new Promise<void>((resolve) => {
      logoutResolverRef.current?.();
      logoutResolverRef.current = resolve;
      setLogoutConfirmOpen(true);
    });
  }, [clearTokenState]);

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL,
  );
  const isAuthenticated = Boolean(user);
  const workspaceConnected = Boolean(user && accessToken);
  const needsWorkspaceReconnect = Boolean(user && !accessToken);

  const connectedServices = React.useMemo<ConnectedServices>(
    () => ({
      drive: workspaceConnected,
      gmail: workspaceConnected,
      docs: workspaceConnected,
      calendar: workspaceConnected,
      cloudSync: Boolean(user && user.emailVerified),
    }),
    [workspaceConnected, user],
  );

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      isAuthenticated,
      isAdmin,
      signingIn,
      accessToken,
      gmailAccessToken: accessToken,
      tokenExpiresAt,
      workspaceConnected,
      needsWorkspaceReconnect,
      connectedServices,
      signIn,
      ensureWorkspaceAccess,
      authorizedFetch,
      clearAccessToken: clearTokenState,
      clearGmailAccessToken: clearTokenState,
      logOut,
    }),
    [
      user,
      authReady,
      isAuthenticated,
      isAdmin,
      signingIn,
      accessToken,
      tokenExpiresAt,
      workspaceConnected,
      needsWorkspaceReconnect,
      connectedServices,
      signIn,
      ensureWorkspaceAccess,
      authorizedFetch,
      clearTokenState,
      logOut,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <Modal
        open={logoutConfirmOpen && Boolean(user)}
        onClose={cancelSignOut}
        title="Sign out of Google?"
        description="Confirm before disconnecting your account from Balu Tools."
        className="sm:max-w-md"
        footer={
          <>
            <button
              type="button"
              data-autofocus
              disabled={signingOut}
              onClick={cancelSignOut}
              className="h-9 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void performSignOut()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {user ? (
            <div className="flex items-center gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
              <GoogleProfileAvatar
                user={user}
                size="md"
                status={workspaceConnected ? "connected" : "paused"}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
                  {user.displayName ?? "Google Account"}
                </p>
                <p className="truncate text-xs text-[var(--text-muted)]">
                  {user.email ?? "Signed in with Google"}
                </p>
              </div>
            </div>
          ) : null}
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Signing out disconnects Google Drive, Gmail, Calendar, Docs, and cloud sync in this
            browser. Local browser tools will keep working without an account.
          </p>
        </div>
      </Modal>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
