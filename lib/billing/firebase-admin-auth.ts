import "server-only";

import { createPrivateKey, createSign } from "node:crypto";
import appletConfig from "../../firebase-applet-config.json";

const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore";
const TOKEN_EXPIRY_SAFETY_MS = 60_000;
const EXPECTED_PROJECT_ID = appletConfig.projectId;
const DEFAULT_DATABASE_ID = appletConfig.firestoreDatabaseId || "(default)";

export interface WalletAdminConfigStatus {
  configured: boolean;
  hasProjectId: boolean;
  hasClientEmail: boolean;
  hasPrivateKey: boolean;
  projectMatchesApp: boolean;
  validClientEmail: boolean;
  validPrivateKey: boolean;
  databaseId: string;
  issues: string[];
}

interface VerifiedServiceAccountConfig {
  projectId: string;
  clientEmail: string;
  privateKeyPem: string;
  databaseId: string;
}

interface CachedAccessToken {
  accessToken: string;
  expiresAtMs: number;
  cacheKey: string;
}

let cachedToken: CachedAccessToken | null = null;
let inflightTokenPromise: Promise<string> | null = null;

function readEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, "\n").trim();
}

function isValidServiceAccountEmail(email: string): boolean {
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.iam\.gserviceaccount\.com$/i.test(email);
}

function isValidRsaPrivateKey(pem: string): boolean {
  if (!pem.includes("BEGIN PRIVATE KEY") && !pem.includes("BEGIN RSA PRIVATE KEY")) {
    return false;
  }
  try {
    const keyObj = createPrivateKey({ key: pem, format: "pem" });
    return keyObj.type === "private" && keyObj.asymmetricKeyType === "rsa";
  } catch {
    return false;
  }
}

/**
 * Returns presence-only validation status for the server-side Firebase Admin
 * service account. Never returns credential values.
 */
export function getWalletAdminConfigStatus(): WalletAdminConfigStatus {
  const projectId = readEnv("FIREBASE_PROJECT_ID");
  const clientEmail = readEnv("FIREBASE_CLIENT_EMAIL");
  const privateKeyPem = normalizePrivateKey(readEnv("FIREBASE_PRIVATE_KEY"));
  const databaseId = readEnv("FIREBASE_DATABASE_ID") || DEFAULT_DATABASE_ID;

  const hasProjectId = projectId.length > 0;
  const hasClientEmail = clientEmail.length > 0;
  const hasPrivateKey = privateKeyPem.length > 0;
  const projectMatchesApp = hasProjectId && projectId === EXPECTED_PROJECT_ID;
  const validClientEmail = hasClientEmail && isValidServiceAccountEmail(clientEmail);
  const validPrivateKey = hasPrivateKey && isValidRsaPrivateKey(privateKeyPem);

  const issues: string[] = [];
  if (!hasProjectId) issues.push("FIREBASE_PROJECT_ID is missing.");
  else if (!projectMatchesApp) {
    issues.push(`FIREBASE_PROJECT_ID does not match configured project (${EXPECTED_PROJECT_ID}).`);
  }
  if (!hasClientEmail) issues.push("FIREBASE_CLIENT_EMAIL is missing.");
  else if (!validClientEmail) {
    issues.push("FIREBASE_CLIENT_EMAIL must be a valid *.iam.gserviceaccount.com email.");
  }
  if (!hasPrivateKey) issues.push("FIREBASE_PRIVATE_KEY is missing.");
  else if (!validPrivateKey) {
    issues.push("FIREBASE_PRIVATE_KEY must be a valid PEM-encoded RSA private key.");
  }

  return {
    configured:
      hasProjectId &&
      hasClientEmail &&
      hasPrivateKey &&
      projectMatchesApp &&
      validClientEmail &&
      validPrivateKey,
    hasProjectId,
    hasClientEmail,
    hasPrivateKey,
    projectMatchesApp,
    validClientEmail,
    validPrivateKey,
    databaseId,
    issues,
  };
}

export function isWalletAdminConfigured(): boolean {
  return getWalletAdminConfigStatus().configured;
}

export function requireWalletAdminConfig(): VerifiedServiceAccountConfig {
  const status = getWalletAdminConfigStatus();
  if (!status.configured) {
    throw new Error(
      `Durable credit wallet is not configured (${status.issues.join(" ") || "missing service account env vars"}).`,
    );
  }
  return {
    projectId: readEnv("FIREBASE_PROJECT_ID"),
    clientEmail: readEnv("FIREBASE_CLIENT_EMAIL"),
    privateKeyPem: normalizePrivateKey(readEnv("FIREBASE_PRIVATE_KEY")),
    databaseId: status.databaseId,
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function createServiceAccountJwt(config: VerifiedServiceAccountConfig, nowSec: number): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: config.clientEmail,
      scope: FIRESTORE_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(config.privateKeyPem));
  return `${signingInput}.${signature}`;
}

async function fetchOAuthAccessToken(config: VerifiedServiceAccountConfig): Promise<CachedAccessToken> {
  const nowSec = Math.floor(Date.now() / 1000);
  const assertion = createServiceAccountJwt(config, nowSec);
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Google OAuth token exchange failed with HTTP ${response.status}.`);
  }

  const data = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token || typeof data.access_token !== "string") {
    throw new Error("Google OAuth token response did not include an access token.");
  }

  const expiresInSec =
    typeof data.expires_in === "number" && Number.isFinite(data.expires_in) && data.expires_in > 60
      ? data.expires_in
      : 3600;

  return {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + expiresInSec * 1000,
    cacheKey: `${config.projectId}:${config.clientEmail}`,
  };
}

/**
 * Mints (or returns cached) short-lived Google OAuth2 bearer token for server-side
 * Firestore REST API transactions. Never expose this token to clients.
 */
export async function getFirestoreAdminAccessToken(): Promise<{
  accessToken: string;
  projectId: string;
  databaseId: string;
}> {
  const config = requireWalletAdminConfig();
  const cacheKey = `${config.projectId}:${config.clientEmail}`;

  if (
    cachedToken &&
    cachedToken.cacheKey === cacheKey &&
    Date.now() < cachedToken.expiresAtMs - TOKEN_EXPIRY_SAFETY_MS
  ) {
    return {
      accessToken: cachedToken.accessToken,
      projectId: config.projectId,
      databaseId: config.databaseId,
    };
  }

  if (!inflightTokenPromise) {
    inflightTokenPromise = fetchOAuthAccessToken(config)
      .then((fresh) => {
        cachedToken = fresh;
        return fresh.accessToken;
      })
      .finally(() => {
        inflightTokenPromise = null;
      });
  }

  const accessToken = await inflightTokenPromise;
  return {
    accessToken,
    projectId: config.projectId,
    databaseId: config.databaseId,
  };
}
