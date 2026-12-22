import "server-only";

import { createHash } from "node:crypto";
import firebaseConfig from "@/firebase-applet-config.json";

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
}

interface CachedIdentity {
  user: VerifiedFirebaseUser;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedIdentity>();
const TOKEN_CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 500;

function pruneTokenCache(now: number): void {
  if (tokenCache.size < MAX_CACHE_ENTRIES) return;
  for (const [key, entry] of tokenCache) {
    if (entry.expiresAt <= now) {
      tokenCache.delete(key);
    }
  }
  if (tokenCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = tokenCache.keys().next().value;
    if (firstKey) tokenCache.delete(firstKey);
  }
}

function getFirebaseWebApiKey(): string | null {
  const fromEnv = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  const fromConfig = (firebaseConfig as { apiKey?: string }).apiKey?.trim();
  return fromConfig || null;
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match?.[1]) return null;
  const token = match[1];
  if (token.length < 40 || token.length > 8192) return null;
  return token;
}

export async function verifyRequestUser(request: Request): Promise<VerifiedFirebaseUser | null> {
  const idToken = extractBearerToken(request);
  if (!idToken) return null;

  const now = Date.now();
  const cacheKey = createHash("sha256").update(idToken).digest("hex");
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
        cache: "no-store",
      },
    );

    if (!response.ok) return null;

    const payload = (await response.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        disabled?: boolean;
      }>;
    };

    const record = payload.users?.[0];
    if (!record?.localId || record.disabled) return null;

    const user: VerifiedFirebaseUser = {
      uid: record.localId,
      email: typeof record.email === "string" ? record.email : null,
      emailVerified: record.emailVerified === true,
      displayName: typeof record.displayName === "string" ? record.displayName : null,
    };

    pruneTokenCache(now);
    tokenCache.set(cacheKey, { user, expiresAt: now + TOKEN_CACHE_TTL_MS });
    return user;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
