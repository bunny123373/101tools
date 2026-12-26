/**
 * Client-side encrypted BYOK API key vault.
 *
 * Security model:
 * - Default storage mode is ALWAYS in-memory only (nothing written to disk).
 * - Optional "Remember on this device" stores keys in IndexedDB encrypted with
 *   AES-GCM (256-bit) using a key derived via PBKDF2-SHA256 (150,000 iterations)
 *   and a random 16-byte salt per vault record. Each write uses a fresh 12-byte IV.
 * - Passphrases are never persisted. Locking clears decrypted keys from memory.
 * - Honest limitation: browser-side encryption reduces casual exposure on disk
 *   or shared profiles, but does NOT protect against malware, malicious browser
 *   extensions, or a compromised browser session.
 */

const DB_NAME = "balu_ai_key_vault_v1";
const DB_VERSION = 1;
const STORE_NAME = "entries";
const PBKDF2_ITERATIONS = 150_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export const VAULT_THREAT_MODEL_NOTE =
  "Browser-side encryption (IndexedDB + AES-GCM + PBKDF2) protects stored keys at rest from casual inspection, but does not protect against malware, compromised extensions, or active XSS in your browser session. Use In-Memory Only on shared or untrusted devices.";

export interface EncryptedVaultEntry {
  connectionId: string;
  providerId: string;
  saltB64: string;
  ivB64: string;
  cipherB64: string;
  updatedAt: string;
}

export interface DecryptedVaultPayload {
  apiKey: string;
  accountId?: string;
}

function isBrowserVaultAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.indexedDB !== "undefined" &&
    typeof window.crypto !== "undefined" &&
    typeof window.crypto.subtle !== "undefined"
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowserVaultAvailable()) {
      reject(new Error("Encrypted browser storage is unavailable in this environment."));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "connectionId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open encrypted key vault."));
  });
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return window.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function getAllEntries(): Promise<EncryptedVaultEntry[]> {
  if (!isBrowserVaultAvailable()) return [];
  const db = await openVaultDb();
  try {
    return await new Promise<EncryptedVaultEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as EncryptedVaultEntry[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error("Could not read encrypted vault."));
    });
  } finally {
    db.close();
  }
}

export async function listStoredVaultConnectionIds(): Promise<string[]> {
  try {
    const entries = await getAllEntries();
    return entries.map((e) => e.connectionId);
  } catch {
    return [];
  }
}

export async function hasEncryptedVaultEntries(): Promise<boolean> {
  const ids = await listStoredVaultConnectionIds();
  return ids.length > 0;
}

export async function encryptAndStoreKey(params: {
  connectionId: string;
  providerId: string;
  apiKey: string;
  accountId?: string;
  passphrase: string;
}): Promise<void> {
  if (!isBrowserVaultAvailable()) {
    throw new Error("Encrypted browser storage is not supported in this browser.");
  }
  const passphrase = params.passphrase.trim();
  if (passphrase.length < 8) {
    throw new Error("Vault passphrase must be at least 8 characters long.");
  }

  const salt = window.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = window.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const aesKey = await deriveAesKey(passphrase, salt);

  const payload: DecryptedVaultPayload = {
    apiKey: params.apiKey,
    ...(params.accountId ? { accountId: params.accountId } : {}),
  };
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    aesKey,
    encoded,
  );

  const entry: EncryptedVaultEntry = {
    connectionId: params.connectionId,
    providerId: params.providerId,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    cipherB64: toBase64(new Uint8Array(cipherBuf)),
    updatedAt: new Date().toISOString(),
  };

  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(entry);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error("Failed to save encrypted credential."));
    });
  } finally {
    db.close();
  }
}

export async function unlockVault(
  passphrase: string,
): Promise<{
  keys: Record<string, DecryptedVaultPayload>;
  failedCount: number;
}> {
  if (!isBrowserVaultAvailable()) {
    throw new Error("Encrypted browser storage is not supported in this browser.");
  }
  const trimmed = passphrase.trim();
  if (!trimmed) {
    throw new Error("Enter your vault passphrase to unlock stored keys.");
  }

  const entries = await getAllEntries();
  if (entries.length === 0) {
    return { keys: {}, failedCount: 0 };
  }

  const keys: Record<string, DecryptedVaultPayload> = {};
  let failedCount = 0;

  for (const entry of entries) {
    try {
      const salt = fromBase64(entry.saltB64);
      const iv = fromBase64(entry.ivB64);
      const cipher = fromBase64(entry.cipherB64);
      const aesKey = await deriveAesKey(trimmed, salt);
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: toArrayBuffer(iv) },
        aesKey,
        toArrayBuffer(cipher),
      );
      const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as Partial<DecryptedVaultPayload>;
      if (typeof parsed.apiKey === "string" && parsed.apiKey.length > 0) {
        keys[entry.connectionId] = {
          apiKey: parsed.apiKey,
          ...(typeof parsed.accountId === "string" && parsed.accountId
            ? { accountId: parsed.accountId }
            : {}),
        };
      } else {
        failedCount += 1;
      }
    } catch {
      failedCount += 1;
    }
  }

  if (Object.keys(keys).length === 0 && failedCount > 0) {
    throw new Error("Incorrect passphrase or unreadable vault entries.");
  }

  return { keys, failedCount };
}

export async function removeStoredKey(connectionId: string): Promise<void> {
  if (!isBrowserVaultAvailable()) return;
  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(connectionId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error("Failed to remove stored credential."));
    });
  } finally {
    db.close();
  }
}

export async function clearVault(): Promise<void> {
  if (!isBrowserVaultAvailable()) return;
  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error("Failed to clear encrypted vault."));
    });
  } finally {
    db.close();
  }
}
