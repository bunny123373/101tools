"use client";

import { getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from "firebase/auth";
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  setLogLevel,
  type Firestore,
  type FirestoreSettings,
} from "firebase/firestore";
import firebaseConfig from "@/firebase-applet-config.json";

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/drive.file",
] as const;

export const GOOGLE_GMAIL_SCOPES = [
  "https://mail.google.com/",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
] as const;

export const GOOGLE_DOCS_SCOPES = [
  "https://www.googleapis.com/auth/documents",
] as const;

export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
] as const;

export const GOOGLE_WORKSPACE_SCOPES = [
  ...GOOGLE_DRIVE_SCOPES,
  ...GOOGLE_GMAIL_SCOPES,
  ...GOOGLE_DOCS_SCOPES,
  ...GOOGLE_CALENDAR_SCOPES,
] as const;

const DEFAULT_PROVISIONED_DB_ID = "ai-studio-balutools-600afdf6-cc26-49ee-9192-7f1d9211f14e";
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  DEFAULT_PROVISIONED_DB_ID;

function createFirestoreInstance(): Firestore {
  if (typeof window === "undefined") {
    return getFirestore(app, firestoreDatabaseId);
  }
  // Suppress transient WebChannel 'Listen' reconnect warnings while keeping all
  // real Firestore errors (offline, configuration, permission-denied) visible.
  setLogLevel("error");
  try {
    // Use WebChannel auto-detection so healthy HTTP/2 connections stream immediately
    // while buffering proxies or restrictive iframes automatically fall back to
    // long-polling. Cap fallback polls at 10s instead of forcing 30s XHR long-polling,
    // which otherwise stalls past Firestore's 10s online-state timeout and logs a
    // false "Could not reach Cloud Firestore backend" error.
    const settings: FirestoreSettings = {
      experimentalAutoDetectLongPolling: true,
      experimentalLongPollingOptions: {
        timeoutSeconds: 10,
      },
      ignoreUndefinedProperties: true,
    };
    return initializeFirestore(app, settings, firestoreDatabaseId);
  } catch {
    return getFirestore(app, firestoreDatabaseId);
  }
}

export const auth = getAuth(app);
export const db = createFirestoreInstance();

// Persists the user's Firebase Google identity across routes, reloads, and tabs.
// Note: OAuth Workspace access tokens remain strictly in memory (never written to storage).
// Avoid mutating Auth persistence during initial module load so `auth.authStateReady()`
// and Firestore's initial token fetch never race on startup.
let persistenceReadyPromise: Promise<void> | null = null;

export function ensureAuthPersistence(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (!persistenceReadyPromise) {
    persistenceReadyPromise = setPersistence(auth, browserLocalPersistence).catch(() => {
      // Fallback gracefully in restricted/private iframe contexts where storage may be limited.
    });
  }
  return persistenceReadyPromise;
}

/**
 * Builds a basic Google Sign-In provider requesting only default identity scopes
 * (`openid email profile`). Prevents Google's unverified sensitive-scope warning
 * screen during normal login.
 */
export function createGoogleBasicProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (loginHint) {
    provider.setCustomParameters({
      login_hint: loginHint,
    });
  } else {
    provider.setCustomParameters({
      prompt: "select_account",
    });
  }
  return provider;
}

/**
 * Builds an incremental Google Workspace OAuth provider used ONLY when the user
 * explicitly connects Google Drive, Gmail, Docs, or Calendar.
 */
export function createGoogleWorkspaceProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  if (loginHint) {
    provider.setCustomParameters({
      login_hint: loginHint,
      include_granted_scopes: "true",
    });
  } else {
    provider.setCustomParameters({
      prompt: "select_account",
      include_granted_scopes: "true",
    });
  }
  return provider;
}

export const googleBasicProvider = createGoogleBasicProvider();
export const googleWorkspaceProvider = createGoogleWorkspaceProvider();
export const googleAuthProvider = googleBasicProvider;
export const googleDriveProvider = googleWorkspaceProvider;
export const googleGmailProvider = googleWorkspaceProvider;
export const googleProvider = googleBasicProvider;

/** Conservative in-memory TTL for Google OAuth access tokens (55 min vs. 60 min actual). */
export const WORKSPACE_TOKEN_TTL_MS = 55 * 60 * 1000;

// Single shared in-memory cache for the unified Google Workspace OAuth access token
// covering Google Drive, Gmail, and Google Docs (never persisted to browser storage).
let cachedWorkspaceToken: string | null = null;
let cachedWorkspaceTokenExpiresAt: number | null = null;

export function getCachedAccessToken(): string | null {
  if (!cachedWorkspaceToken) return null;
  if (cachedWorkspaceTokenExpiresAt !== null && Date.now() >= cachedWorkspaceTokenExpiresAt) {
    cachedWorkspaceToken = null;
    cachedWorkspaceTokenExpiresAt = null;
    return null;
  }
  return cachedWorkspaceToken;
}

export function getCachedAccessTokenExpiresAt(): number | null {
  if (!getCachedAccessToken()) return null;
  return cachedWorkspaceTokenExpiresAt;
}

export function setCachedAccessToken(token: string | null, ttlMs = WORKSPACE_TOKEN_TTL_MS): void {
  cachedWorkspaceToken = token;
  cachedWorkspaceTokenExpiresAt = token ? Date.now() + ttlMs : null;
}

export function getCachedGmailAccessToken(): string | null {
  return getCachedAccessToken();
}

export function setCachedGmailAccessToken(token: string | null): void {
  setCachedAccessToken(token);
}

export const BOOTSTRAPPED_ADMIN_EMAIL = "steveharringtone999@gmail.com";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTestStarted = false;
let connectionTestRetryBound = false;

type EndpointProbeResult = "ok" | "invalid" | "unreachable";

async function probeFirestoreEndpoint(): Promise<EndpointProbeResult> {
  const cfg = firebaseConfig as { projectId?: string; apiKey?: string };
  if (!cfg.projectId || !cfg.apiKey || !firestoreDatabaseId) {
    return "invalid";
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/test/connection?key=${encodeURIComponent(cfg.apiKey)}`,
      { method: "GET", signal: controller.signal },
    );
    // 200 or 403 proves the project, API key, and named Firestore database are valid and reachable.
    // 400 or 404 indicates an invalid API key, project ID, or missing database ID.
    if (res.status === 400 || res.status === 404) {
      return "invalid";
    }
    return "ok";
  } catch {
    // Network abort or transient connectivity issue — do not misreport as bad config.
    return "unreachable";
  } finally {
    clearTimeout(timeout);
  }
}

async function waitForPageSettled(): Promise<void> {
  if (typeof document === "undefined" || document.readyState === "complete") {
    return;
  }
  await new Promise<void>((resolve) => {
    const done = () => {
      window.removeEventListener("load", done);
      resolve();
    };
    window.addEventListener("load", done, { once: true });
    setTimeout(done, 2500);
  });
}

function scheduleConnectionRetryOnOnline(): void {
  if (connectionTestRetryBound || typeof window === "undefined") return;
  connectionTestRetryBound = true;
  window.addEventListener(
    "online",
    () => {
      connectionTestRetryBound = false;
      connectionTestStarted = false;
      void testConnection();
    },
    { once: true },
  );
}

async function testConnection() {
  if (connectionTestStarted) return;
  connectionTestStarted = true;

  try {
    await waitForPageSettled();
    if (
      typeof navigator !== "undefined" &&
      navigator.onLine === false
    ) {
      scheduleConnectionRetryOnOnline();
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      connectionTestStarted = false;
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          document.removeEventListener("visibilitychange", onVisibilityChange);
          void testConnection();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      return;
    }

    const endpoint = await probeFirestoreEndpoint();
    if (endpoint === "invalid") {
      console.error("Please check your Firebase configuration.");
      return;
    }
    if (endpoint === "unreachable") {
      // Avoid opening a WebChannel stream that will immediately emit a noisy
      // offline error while connectivity is unavailable; retry once online.
      scheduleConnectionRetryOnOnline();
      return;
    }

    await Promise.race([
      auth.authStateReady(),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      scheduleConnectionRetryOnOnline();
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      connectionTestStarted = false;
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          document.removeEventListener("visibilitychange", onVisibilityChange);
          void testConnection();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      return;
    }
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    const code = (error as { code?: string })?.code ?? "";
    const msg = error instanceof Error ? error.message.toLowerCase() : "";
    if (msg.includes("the client is offline") || code === "unavailable") {
      const recheck = await probeFirestoreEndpoint();
      if (recheck === "invalid") {
        console.error("Please check your Firebase configuration.");
      } else {
        scheduleConnectionRetryOnOnline();
      }
    }
    // Skip logging for permission-denied or transient offline timeouts on this startup probe.
  }
}

if (typeof window !== "undefined") {
  void testConnection();
}
