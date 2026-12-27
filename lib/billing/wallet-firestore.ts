import "server-only";

import { getFirestoreAdminAccessToken, isWalletAdminConfigured } from "./firebase-admin-auth";
import {
  CreditWalletEngine,
  WalletLedgerError,
  type BillingOrderRecord,
  type BillingPaymentIndexRecord,
  type CreditWalletRecord,
  type DurableEntitlementRecord,
  type WalletTransactionContext,
  type WalletTransactionRecord,
  type WalletTransactionStore,
} from "./wallet-ledger";

const FIRESTORE_REST_BASE = "https://firestore.googleapis.com/v1";
const MAX_TX_ATTEMPTS = 5;

type FsValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { mapValue: { fields?: Record<string, FsValue> } };

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
}

interface FsFieldTransform {
  fieldPath: string;
  setToServerValue: "REQUEST_TIME";
}

interface FsWrite {
  update: {
    name: string;
    fields: Record<string, FsValue>;
  };
  currentDocument?: { exists: boolean };
  updateTransforms?: FsFieldTransform[];
}

function encodeValue(value: unknown): FsValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (Number.isInteger(value)) return { integerValue: String(value) };
    return { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "object") {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function decodeValue(value: FsValue | undefined): unknown {
  if (!value) return undefined;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number.parseInt(value.integerValue, 10);
  if ("doubleValue" in value) return value.doubleValue;
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("mapValue" in value) {
    const out: Record<string, unknown> = {};
    const fields = value.mapValue.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function encodeFields(obj: Record<string, unknown>): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      fields[key] = encodeValue(value);
    }
  }
  return fields;
}

function decodeDocument<T>(doc: FsDocument | null): T | null {
  if (!doc?.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc.fields)) {
    out[key] = decodeValue(value);
  }
  return out as T;
}

function buildWrite(params: {
  docName: string;
  data: Record<string, unknown>;
  mustNotExist: boolean;
  serverTimeFields: string[];
}): FsWrite {
  const cleaned: Record<string, unknown> = { ...params.data };
  const transforms: FsFieldTransform[] = [];
  for (const field of params.serverTimeFields) {
    delete cleaned[field];
    transforms.push({ fieldPath: field, setToServerValue: "REQUEST_TIME" });
  }
  return {
    update: {
      name: params.docName,
      fields: encodeFields(cleaned),
    },
    ...(params.mustNotExist ? { currentDocument: { exists: false } } : {}),
    ...(transforms.length > 0 ? { updateTransforms: transforms } : {}),
  };
}

function databaseRoot(projectId: string, databaseId: string): string {
  return `projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}`;
}

function docUrl(dbRoot: string, path: string, txId?: string): string {
  const base = `${FIRESTORE_REST_BASE}/${dbRoot}/documents/${path}`;
  return txId ? `${base}?transaction=${encodeURIComponent(txId)}` : base;
}

function fullDocName(projectId: string, databaseId: string, path: string): string {
  return `projects/${projectId}/databases/${databaseId}/documents/${path}`;
}

function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment);
}

async function getDoc(params: {
  accessToken: string;
  dbRoot: string;
  path: string;
  transactionId?: string;
}): Promise<FsDocument | null> {
  const response = await fetch(docUrl(params.dbRoot, params.path, params.transactionId), {
    method: "GET",
    headers: { authorization: `Bearer ${params.accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Firestore GET failed with HTTP ${response.status}.`);
  }
  return (await response.json()) as FsDocument;
}

async function beginTransaction(accessToken: string, dbRoot: string): Promise<string> {
  const response = await fetch(`${FIRESTORE_REST_BASE}/${dbRoot}/documents:beginTransaction`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ options: { readWrite: {} } }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Firestore beginTransaction failed with HTTP ${response.status}.`);
  }
  const data = (await response.json()) as { transaction?: string };
  if (!data.transaction) {
    throw new Error("Firestore beginTransaction did not return a transaction handle.");
  }
  return data.transaction;
}

async function rollbackTransaction(
  accessToken: string,
  dbRoot: string,
  transactionId: string,
): Promise<void> {
  await fetch(`${FIRESTORE_REST_BASE}/${dbRoot}/documents:rollback`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ transaction: transactionId }),
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  }).catch(() => {
    // Best effort cleanup only.
  });
}

async function commitTransaction(params: {
  accessToken: string;
  dbRoot: string;
  transactionId: string;
  writes: FsWrite[];
}): Promise<{ ok: true } | { ok: false; retryable: boolean; status: number }> {
  const response = await fetch(`${FIRESTORE_REST_BASE}/${params.dbRoot}/documents:commit`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${params.accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      transaction: params.transactionId,
      writes: params.writes,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (response.ok) return { ok: true };
  const retryable = response.status === 409 || response.status === 429 || response.status === 503;
  return { ok: false, retryable, status: response.status };
}

function createFirestoreWalletStore(): WalletTransactionStore {
  const walletPath = (uid: string) => `users/${encodePathSegment(uid)}/wallet/current`;
  const txPath = (uid: string, txId: string) =>
    `users/${encodePathSegment(uid)}/walletTransactions/${encodePathSegment(txId)}`;
  const orderPath = (orderId: string) => `billingOrders/${encodePathSegment(orderId)}`;
  const paymentPath = (paymentKey: string) => `billingPayments/${encodePathSegment(paymentKey)}`;
  const entitlementPath = (uid: string) => `users/${encodePathSegment(uid)}/entitlements/current`;

  return {
    async runTransaction<T>(fn: (tx: WalletTransactionContext) => Promise<T>): Promise<T> {
      if (!isWalletAdminConfigured()) {
        throw new WalletLedgerError(
          "wallet_not_configured",
          "Durable Firestore credit wallet is paused until Firebase service account environment variables are configured.",
        );
      }

      const { accessToken, projectId, databaseId } = await getFirestoreAdminAccessToken();
      const dbRoot = databaseRoot(projectId, databaseId);

      for (let attempt = 1; attempt <= MAX_TX_ATTEMPTS; attempt += 1) {
        const transactionId = await beginTransaction(accessToken, dbRoot);
        const writes: FsWrite[] = [];

        const ctx: WalletTransactionContext = {
          async getWallet(uid) {
            return decodeDocument<CreditWalletRecord>(
              await getDoc({ accessToken, dbRoot, path: walletPath(uid), transactionId }),
            );
          },
          async getTransaction(uid, id) {
            return decodeDocument<WalletTransactionRecord>(
              await getDoc({ accessToken, dbRoot, path: txPath(uid, id), transactionId }),
            );
          },
          async getOrder(orderId) {
            return decodeDocument<BillingOrderRecord>(
              await getDoc({ accessToken, dbRoot, path: orderPath(orderId), transactionId }),
            );
          },
          async getPaymentIndex(paymentKey) {
            return decodeDocument<BillingPaymentIndexRecord>(
              await getDoc({ accessToken, dbRoot, path: paymentPath(paymentKey), transactionId }),
            );
          },
          async getEntitlement(uid) {
            return decodeDocument<DurableEntitlementRecord>(
              await getDoc({ accessToken, dbRoot, path: entitlementPath(uid), transactionId }),
            );
          },
          setWallet(uid, record, serverTime) {
            writes.push(
              buildWrite({
                docName: fullDocName(projectId, databaseId, walletPath(uid)),
                data: record as unknown as Record<string, unknown>,
                mustNotExist: false,
                serverTimeFields: serverTime ? ["updatedAt"] : [],
              }),
            );
          },
          createTransaction(uid, record, serverTime) {
            writes.push(
              buildWrite({
                docName: fullDocName(projectId, databaseId, txPath(uid, record.id)),
                data: record as unknown as Record<string, unknown>,
                mustNotExist: true,
                serverTimeFields: serverTime ? ["createdAt"] : [],
              }),
            );
          },
          createOrder(record, serverTime) {
            writes.push(
              buildWrite({
                docName: fullDocName(projectId, databaseId, orderPath(record.orderId)),
                data: record as unknown as Record<string, unknown>,
                mustNotExist: true,
                serverTimeFields: serverTime ? ["createdAt", "updatedAt"] : [],
              }),
            );
          },
          setOrder(record, serverTime) {
            writes.push(
              buildWrite({
                docName: fullDocName(projectId, databaseId, orderPath(record.orderId)),
                data: record as unknown as Record<string, unknown>,
                mustNotExist: false,
                serverTimeFields: serverTime ? ["updatedAt"] : [],
              }),
            );
          },
          createPaymentIndex(record, serverTime) {
            writes.push(
              buildWrite({
                docName: fullDocName(projectId, databaseId, paymentPath(record.paymentKey)),
                data: record as unknown as Record<string, unknown>,
                mustNotExist: true,
                serverTimeFields: serverTime ? ["createdAt", "updatedAt"] : [],
              }),
            );
          },
          setPaymentIndex(record, serverTime) {
            writes.push(
              buildWrite({
                docName: fullDocName(projectId, databaseId, paymentPath(record.paymentKey)),
                data: record as unknown as Record<string, unknown>,
                mustNotExist: false,
                serverTimeFields: serverTime ? ["updatedAt"] : [],
              }),
            );
          },
          setEntitlement(uid, record, serverTime) {
            writes.push(
              buildWrite({
                docName: fullDocName(projectId, databaseId, entitlementPath(uid)),
                data: record as unknown as Record<string, unknown>,
                mustNotExist: false,
                serverTimeFields: serverTime ? ["updatedAt"] : [],
              }),
            );
          },
        };

        let result: T;
        try {
          result = await fn(ctx);
        } catch (error) {
          await rollbackTransaction(accessToken, dbRoot, transactionId);
          throw error;
        }

        if (writes.length === 0) {
          await rollbackTransaction(accessToken, dbRoot, transactionId);
          return result;
        }

        const committed = await commitTransaction({
          accessToken,
          dbRoot,
          transactionId,
          writes,
        });

        if (committed.ok) return result;
        if (!committed.retryable || attempt === MAX_TX_ATTEMPTS) {
          throw new WalletLedgerError(
            "conflict",
            `Firestore transaction commit failed with HTTP ${committed.status}.`,
          );
        }

        // Bounded backoff with jitter before retrying contended transactions.
        const delayMs = 40 * attempt + Math.floor(Math.random() * 60);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      throw new WalletLedgerError("conflict", "Firestore transaction exceeded maximum retries.");
    },

    async getWallet(uid) {
      if (!isWalletAdminConfigured()) return null;
      const { accessToken, projectId, databaseId } = await getFirestoreAdminAccessToken();
      const dbRoot = databaseRoot(projectId, databaseId);
      return decodeDocument<CreditWalletRecord>(
        await getDoc({ accessToken, dbRoot, path: walletPath(uid) }),
      );
    },

    async getEntitlement(uid) {
      if (!isWalletAdminConfigured()) return null;
      const { accessToken, projectId, databaseId } = await getFirestoreAdminAccessToken();
      const dbRoot = databaseRoot(projectId, databaseId);
      return decodeDocument<DurableEntitlementRecord>(
        await getDoc({ accessToken, dbRoot, path: entitlementPath(uid) }),
      );
    },
  };
}

let cachedEngine: CreditWalletEngine | null = null;

export function getCreditWalletEngine(): CreditWalletEngine {
  if (!cachedEngine) {
    cachedEngine = new CreditWalletEngine(createFirestoreWalletStore());
  }
  return cachedEngine;
}

export async function safeGetPaidWalletBalance(uid: string): Promise<number> {
  if (!isWalletAdminConfigured()) return 0;
  try {
    return await getCreditWalletEngine().getWalletBalance(uid);
  } catch (error) {
    console.warn(
      "[wallet] failed to read durable paid wallet balance:",
      error instanceof Error ? error.message : String(error),
    );
    return 0;
  }
}

export async function safeGetDurableEntitlement(
  uid: string,
): Promise<DurableEntitlementRecord | null> {
  if (!isWalletAdminConfigured()) return null;
  try {
    const ent = await getCreditWalletEngine().getEntitlement(uid);
    if (!ent) return null;
    if (
      (ent.status === "active" || ent.status === "trialing") &&
      ent.currentPeriodEnd &&
      Date.parse(ent.currentPeriodEnd) <= Date.now()
    ) {
      return { ...ent, plan: "free", status: "none", interval: undefined, currentPeriodEnd: undefined };
    }
    return ent;
  } catch (error) {
    console.warn(
      "[wallet] failed to read durable entitlement:",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}
