/**
 * Pure transactional Credit Wallet, append-only Ledger, and idempotent
 * Billing Order engine.
 *
 * Intentionally free of `server-only`, Next.js runtime imports, and network
 * clients so automated tests (`npx tsx scripts/test-credit-wallet.ts`) can
 * exercise the exact production concurrency, idempotency, replay-protection,
 * refund, and pricing logic against an optimistic-concurrency in-memory store.
 */

import {
  CREDIT_PACK_MAP,
  PLAN_PRICING,
  isBillingCurrency,
  isBillingInterval,
  isCreditPackId,
  isPaidPlanId,
  type BillingCurrency,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "./catalog";
import type { PlanId } from "./plans";

export type WalletProvider = "stripe" | "razorpay" | "upi" | "admin" | "system";
export type OrderKind = "credits" | "plan";
export type OrderStatus = "pending" | "paid" | "failed" | "refunded";
export type LedgerEntryType = "purchase" | "spend" | "refund" | "adjustment" | "plan_activation";
export type EntitlementStatus =
  | "none"
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "incomplete";

export type WalletLedgerErrorCode =
  | "wallet_not_configured"
  | "invalid_input"
  | "order_not_found"
  | "order_already_exists"
  | "order_not_payable"
  | "payment_replay_mismatch"
  | "owner_mismatch"
  | "amount_mismatch"
  | "currency_mismatch"
  | "insufficient_credits"
  | "conflict";

export class WalletLedgerError extends Error {
  constructor(
    readonly code: WalletLedgerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "WalletLedgerError";
  }
}

export interface CreditWalletRecord {
  ownerId: string;
  paidCredits: number;
  lifetimePurchased: number;
  lifetimeSpent: number;
  lifetimeRefunded: number;
  version: number;
  lastTransactionId?: string;
  updatedAt: string;
}

export interface WalletTransactionRecord {
  id: string;
  ownerId: string;
  type: LedgerEntryType;
  deltaCredits: number;
  balanceBefore: number;
  balanceAfter: number;
  provider: WalletProvider;
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  idempotencyKey?: string;
  amountMinor?: number;
  currency?: BillingCurrency;
  description: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface BillingOrderRecord {
  orderId: string;
  ownerId: string;
  provider: Exclude<WalletProvider, "admin" | "system">;
  kind: OrderKind;
  status: OrderStatus;
  amountMinor: number;
  currency: BillingCurrency;
  credits?: number;
  packId?: CreditPackId;
  plan?: PaidPlanId;
  interval?: BillingInterval;
  paymentId?: string;
  refundId?: string;
  failureReason?: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  failedAt?: string;
  refundedAt?: string;
}

export interface BillingPaymentIndexRecord {
  paymentKey: string;
  provider: Exclude<WalletProvider, "admin" | "system">;
  paymentId: string;
  orderId: string;
  ownerId: string;
  amountMinor: number;
  currency: BillingCurrency;
  status: "paid" | "refunded";
  transactionId: string;
  refundId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DurableEntitlementRecord {
  ownerId: string;
  plan: PlanId;
  status: EntitlementStatus;
  interval?: BillingInterval;
  currency?: BillingCurrency;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd?: boolean;
  updatedAt: string;
}

export interface WalletTransactionContext {
  getWallet(uid: string): Promise<CreditWalletRecord | null>;
  getTransaction(uid: string, txId: string): Promise<WalletTransactionRecord | null>;
  getOrder(orderId: string): Promise<BillingOrderRecord | null>;
  getPaymentIndex(paymentKey: string): Promise<BillingPaymentIndexRecord | null>;
  getEntitlement(uid: string): Promise<DurableEntitlementRecord | null>;

  setWallet(uid: string, record: CreditWalletRecord, serverTime: boolean): void;
  createTransaction(uid: string, record: WalletTransactionRecord, serverTime: boolean): void;
  createOrder(record: BillingOrderRecord, serverTime: boolean): void;
  setOrder(record: BillingOrderRecord, serverTime: boolean): void;
  createPaymentIndex(record: BillingPaymentIndexRecord, serverTime: boolean): void;
  setPaymentIndex(record: BillingPaymentIndexRecord, serverTime: boolean): void;
  setEntitlement(uid: string, record: DurableEntitlementRecord, serverTime: boolean): void;
}

export interface WalletTransactionStore {
  runTransaction<T>(fn: (tx: WalletTransactionContext) => Promise<T>): Promise<T>;
  getWallet?(uid: string): Promise<CreditWalletRecord | null>;
  getEntitlement?(uid: string): Promise<DurableEntitlementRecord | null>;
}

const SAFE_ID_RE = /^[a-zA-Z0-9._\-:]{1,128}$/;
const SECRET_KEY_RE = /secret|private|token|password|signature|authorization|api.?key|email/i;

export function sanitizeId(raw: string, label = "id"): string {
  const cleaned = raw.trim();
  if (!cleaned || !SAFE_ID_RE.test(cleaned)) {
    throw new WalletLedgerError("invalid_input", `Invalid ${label}.`);
  }
  return cleaned;
}

export function normalizeDocIdPart(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 60);
  if (!cleaned) {
    throw new WalletLedgerError("invalid_input", "Identifier must not be empty.");
  }
  return cleaned;
}

export function paymentIndexKey(
  provider: Exclude<WalletProvider, "admin" | "system">,
  paymentId: string,
): string {
  return `${provider}_${normalizeDocIdPart(paymentId)}`;
}

export function paymentTransactionId(
  provider: Exclude<WalletProvider, "admin" | "system">,
  paymentId: string,
): string {
  return `pay_${provider}_${normalizeDocIdPart(paymentId)}`;
}

export function refundTransactionId(
  provider: Exclude<WalletProvider, "admin" | "system">,
  refundId: string,
): string {
  return `refund_${provider}_${normalizeDocIdPart(refundId)}`;
}

export function spendTransactionId(idempotencyKey: string): string {
  return `spend_${normalizeDocIdPart(idempotencyKey)}`;
}

export function sanitizeMetadata(
  raw?: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= 16) break;
    if (!key || key.length > 48 || SECRET_KEY_RE.test(key)) continue;
    if (typeof value === "string") {
      out[key] = value.slice(0, 160);
      count += 1;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
      count += 1;
    } else if (typeof value === "boolean") {
      out[key] = value;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function assertPositiveInt(value: number, label: string, max = 10_000_000): number {
  if (!Number.isInteger(value) || value <= 0 || value > max) {
    throw new WalletLedgerError("invalid_input", `${label} must be a positive integer.`);
  }
  return value;
}

export interface CreateOrderInput {
  orderId: string;
  ownerId: string;
  provider: Exclude<WalletProvider, "admin" | "system">;
  currency: BillingCurrency;
  kind: OrderKind;
  packId?: CreditPackId;
  plan?: PaidPlanId;
  interval?: BillingInterval;
  description?: string;
}

export interface PostPaymentInput {
  orderId: string;
  provider: Exclude<WalletProvider, "admin" | "system">;
  paymentId: string;
  expectedOwnerId?: string;
  amountMinor: number;
  currency: BillingCurrency;
  method?: string;
  metadata?: Record<string, unknown>;
}

export interface PostPaymentResult {
  alreadyProcessed: boolean;
  order: BillingOrderRecord;
  wallet: CreditWalletRecord | null;
  entitlement: DurableEntitlementRecord | null;
  transactionId: string;
  creditsAdded: number;
}

export interface MarkOrderFailedInput {
  orderId: string;
  provider: Exclude<WalletProvider, "admin" | "system">;
  reason?: string;
}

export interface PostRefundInput {
  orderId?: string;
  provider: Exclude<WalletProvider, "admin" | "system">;
  paymentId?: string;
  refundId: string;
  amountMinor?: number;
  currency?: BillingCurrency;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface PostRefundResult {
  alreadyProcessed: boolean;
  order: BillingOrderRecord;
  wallet: CreditWalletRecord | null;
  entitlement: DurableEntitlementRecord | null;
  transactionId: string;
  creditsDebited: number;
  shortfallCredits: number;
}

export interface SpendCreditsInput {
  uid: string;
  amount: number;
  idempotencyKey?: string;
  description?: string;
  allowPartial?: boolean;
  metadata?: Record<string, unknown>;
}

export interface SpendCreditsResult {
  alreadyProcessed: boolean;
  spent: number;
  balanceBefore: number;
  balanceAfter: number;
  transactionId: string | null;
}

export interface SyncEntitlementInput {
  uid: string;
  plan: PlanId;
  status: EntitlementStatus;
  interval?: BillingInterval | null;
  currency?: BillingCurrency | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
}

export class CreditWalletEngine {
  constructor(
    private readonly store: WalletTransactionStore,
    private readonly nowIso: () => string = () => new Date().toISOString(),
  ) {}

  /**
   * Resolves authoritative order pricing exclusively from the server-side catalog.
   * Clients never pass payable amounts or credit counts.
   */
  async createOrder(input: CreateOrderInput): Promise<BillingOrderRecord> {
    const orderId = sanitizeId(input.orderId, "orderId");
    const ownerId = sanitizeId(input.ownerId, "ownerId");
    if (!isBillingCurrency(input.currency)) {
      throw new WalletLedgerError("invalid_input", "Unsupported billing currency.");
    }

    const now = this.nowIso();
    let order: BillingOrderRecord;

    if (input.kind === "credits") {
      if (!isCreditPackId(input.packId)) {
        throw new WalletLedgerError("invalid_input", "Unknown credit pack.");
      }
      const pack = CREDIT_PACK_MAP[input.packId];
      order = {
        orderId,
        ownerId,
        provider: input.provider,
        kind: "credits",
        status: "pending",
        amountMinor: pack.priceMinor[input.currency],
        currency: input.currency,
        credits: pack.credits,
        packId: pack.id,
        description: input.description ?? `${pack.name} (${pack.credits} AI credits)`,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      if (!isPaidPlanId(input.plan) || !isBillingInterval(input.interval)) {
        throw new WalletLedgerError("invalid_input", "Invalid subscription plan or interval.");
      }
      const price = PLAN_PRICING[input.plan][input.currency];
      const amountMinor = input.interval === "yearly" ? price.yearlyMinor : price.monthlyMinor;
      const planLabel = input.plan === "business" ? "Business" : "Pro";
      const intervalLabel = input.interval === "yearly" ? "Yearly" : "Monthly";
      order = {
        orderId,
        ownerId,
        provider: input.provider,
        kind: "plan",
        status: "pending",
        amountMinor,
        currency: input.currency,
        plan: input.plan,
        interval: input.interval,
        description: input.description ?? `Balu Tools ${planLabel} (${intervalLabel})`,
        createdAt: now,
        updatedAt: now,
      };
    }

    return this.store.runTransaction(async (tx) => {
      const existing = await tx.getOrder(orderId);
      if (existing) {
        if (existing.ownerId !== ownerId || existing.provider !== input.provider) {
          throw new WalletLedgerError("order_already_exists", "Order ID already exists.");
        }
        return existing;
      }
      tx.createOrder(order, true);
      return order;
    });
  }

  /**
   * Atomically verifies and posts a confirmed payment inside a single transaction.
   * Rejects replay across different orders/users, amount/currency mismatches,
   * duplicate payment credits, and updates to already-refunded orders.
   */
  async postVerifiedPayment(input: PostPaymentInput): Promise<PostPaymentResult> {
    const orderId = sanitizeId(input.orderId, "orderId");
    const paymentId = sanitizeId(input.paymentId, "paymentId");
    if (!isBillingCurrency(input.currency)) {
      throw new WalletLedgerError("currency_mismatch", "Unsupported payment currency.");
    }
    const amountMinor = assertPositiveInt(input.amountMinor, "amountMinor", 100_000_000);
    const payKey = paymentIndexKey(input.provider, paymentId);
    const txId = paymentTransactionId(input.provider, paymentId);

    return this.store.runTransaction(async (tx) => {
      const [order, existingPayment, existingLedger] = await Promise.all([
        tx.getOrder(orderId),
        tx.getPaymentIndex(payKey),
        null,
      ]);
      void existingLedger;

      if (!order) {
        throw new WalletLedgerError("order_not_found", `Billing order "${orderId}" was not found.`);
      }
      if (order.provider !== input.provider) {
        throw new WalletLedgerError("payment_replay_mismatch", "Payment provider does not match order.");
      }
      if (input.expectedOwnerId && order.ownerId !== input.expectedOwnerId) {
        throw new WalletLedgerError("owner_mismatch", "Order does not belong to the signed-in user.");
      }

      const [walletExisting, entitlementExisting, ledgerExisting] = await Promise.all([
        tx.getWallet(order.ownerId),
        tx.getEntitlement(order.ownerId),
        tx.getTransaction(order.ownerId, txId),
      ]);

      // Idempotent duplicate check with strict cross-order/cross-user replay protection.
      if (existingPayment) {
        if (
          existingPayment.orderId !== order.orderId ||
          existingPayment.ownerId !== order.ownerId ||
          existingPayment.provider !== input.provider ||
          existingPayment.amountMinor !== amountMinor ||
          existingPayment.currency !== input.currency
        ) {
          throw new WalletLedgerError(
            "payment_replay_mismatch",
            "Payment ID was already recorded for a different order, user, or amount.",
          );
        }
        return {
          alreadyProcessed: true,
          order,
          wallet: walletExisting,
          entitlement: entitlementExisting,
          transactionId: existingPayment.transactionId,
          creditsAdded: 0,
        };
      }

      if (ledgerExisting) {
        if (ledgerExisting.orderId && ledgerExisting.orderId !== order.orderId) {
          throw new WalletLedgerError(
            "payment_replay_mismatch",
            "Payment transaction already belongs to a different order.",
          );
        }
        return {
          alreadyProcessed: true,
          order,
          wallet: walletExisting,
          entitlement: entitlementExisting,
          transactionId: txId,
          creditsAdded: 0,
        };
      }

      if (order.status === "paid" || order.status === "refunded") {
        if (order.paymentId === paymentId) {
          return {
            alreadyProcessed: true,
            order,
            wallet: walletExisting,
            entitlement: entitlementExisting,
            transactionId: txId,
            creditsAdded: 0,
          };
        }
        throw new WalletLedgerError(
          "order_not_payable",
          `Order "${orderId}" is already ${order.status} with a different payment.`,
        );
      }

      if (order.amountMinor !== amountMinor) {
        throw new WalletLedgerError(
          "amount_mismatch",
          `Payment amount (${amountMinor}) does not match order amount (${order.amountMinor}).`,
        );
      }
      if (order.currency !== input.currency) {
        throw new WalletLedgerError(
          "currency_mismatch",
          `Payment currency (${input.currency}) does not match order currency (${order.currency}).`,
        );
      }

      const now = this.nowIso();
      const baseMeta = sanitizeMetadata({
        ...(input.metadata ?? {}),
        ...(input.method ? { method: input.method } : {}),
        ...(order.packId ? { packId: order.packId } : {}),
        ...(order.plan ? { plan: order.plan } : {}),
        ...(order.interval ? { interval: order.interval } : {}),
      });

      const currentWallet: CreditWalletRecord = walletExisting ?? {
        ownerId: order.ownerId,
        paidCredits: 0,
        lifetimePurchased: 0,
        lifetimeSpent: 0,
        lifetimeRefunded: 0,
        version: 0,
        updatedAt: now,
      };

      const nextOrder: BillingOrderRecord = {
        ...order,
        status: "paid",
        paymentId,
        paidAt: now,
        updatedAt: now,
        failureReason: undefined,
      };

      let nextWallet: CreditWalletRecord = currentWallet;
      let nextEntitlement: DurableEntitlementRecord | null = entitlementExisting;
      let creditsAdded = 0;

      if (order.kind === "credits") {
        creditsAdded = assertPositiveInt(order.credits ?? 0, "order.credits", 100_000);
        const balanceBefore = currentWallet.paidCredits;
        const balanceAfter = balanceBefore + creditsAdded;

        nextWallet = {
          ...currentWallet,
          paidCredits: balanceAfter,
          lifetimePurchased: currentWallet.lifetimePurchased + creditsAdded,
          version: currentWallet.version + 1,
          lastTransactionId: txId,
          updatedAt: now,
        };

        tx.setWallet(order.ownerId, nextWallet, true);
        tx.createTransaction(
          order.ownerId,
          {
            id: txId,
            ownerId: order.ownerId,
            type: "purchase",
            deltaCredits: creditsAdded,
            balanceBefore,
            balanceAfter,
            provider: input.provider,
            orderId: order.orderId,
            paymentId,
            amountMinor,
            currency: input.currency,
            description: order.description,
            ...(baseMeta ? { metadata: baseMeta } : {}),
            createdAt: now,
          },
          true,
        );
      } else {
        if (!order.plan || !order.interval) {
          throw new WalletLedgerError("invalid_input", "Plan order is missing plan or interval.");
        }
        const durationDays = order.interval === "yearly" ? 365 : 30;
        const nowMs = Date.parse(now);
        const existingEndMs =
          entitlementExisting?.status === "active" && entitlementExisting.currentPeriodEnd
            ? Date.parse(entitlementExisting.currentPeriodEnd)
            : Number.NaN;
        const baseMs = Number.isFinite(existingEndMs) && existingEndMs > nowMs ? existingEndMs : nowMs;
        const currentPeriodEnd = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();

        nextEntitlement = {
          ownerId: order.ownerId,
          plan: order.plan,
          status: "active",
          interval: order.interval,
          currency: order.currency,
          currentPeriodEnd,
          cancelAtPeriodEnd: false,
          updatedAt: now,
        };
        tx.setEntitlement(order.ownerId, nextEntitlement, true);

        tx.createTransaction(
          order.ownerId,
          {
            id: txId,
            ownerId: order.ownerId,
            type: "plan_activation",
            deltaCredits: 0,
            balanceBefore: currentWallet.paidCredits,
            balanceAfter: currentWallet.paidCredits,
            provider: input.provider,
            orderId: order.orderId,
            paymentId,
            amountMinor,
            currency: input.currency,
            description: order.description,
            ...(baseMeta ? { metadata: baseMeta } : {}),
            createdAt: now,
          },
          true,
        );
      }

      tx.setOrder(nextOrder, true);
      tx.createPaymentIndex(
        {
          paymentKey: payKey,
          provider: input.provider,
          paymentId,
          orderId: order.orderId,
          ownerId: order.ownerId,
          amountMinor,
          currency: input.currency,
          status: "paid",
          transactionId: txId,
          createdAt: now,
          updatedAt: now,
        },
        true,
      );

      return {
        alreadyProcessed: false,
        order: nextOrder,
        wallet: order.kind === "credits" ? nextWallet : walletExisting,
        entitlement: nextEntitlement,
        transactionId: txId,
        creditsAdded,
      };
    });
  }

  /**
   * Records a failed payment without granting credits. Never downgrades an order
   * that is already `paid` or `refunded` (protects against out-of-order webhooks).
   */
  async markOrderFailed(input: MarkOrderFailedInput): Promise<{ updated: boolean; order: BillingOrderRecord | null }> {
    const orderId = sanitizeId(input.orderId, "orderId");
    return this.store.runTransaction(async (tx) => {
      const order = await tx.getOrder(orderId);
      if (!order) return { updated: false, order: null };
      if (order.provider !== input.provider) {
        throw new WalletLedgerError("payment_replay_mismatch", "Provider mismatch on failed order update.");
      }
      if (order.status === "paid" || order.status === "refunded") {
        return { updated: false, order };
      }
      const now = this.nowIso();
      const updated: BillingOrderRecord = {
        ...order,
        status: "failed",
        failureReason: (input.reason ?? "payment_failed").slice(0, 160),
        failedAt: now,
        updatedAt: now,
      };
      tx.setOrder(updated, true);
      return { updated: true, order: updated };
    });
  }

  /**
   * Atomically appends a compensating refund ledger entry, prevents replay,
   * never drives `paidCredits` negative (records any already-spent shortfall),
   * marks the order/payment index refunded, and cancels matching active plans on
   * full refund.
   */
  async postRefundOrReversal(input: PostRefundInput): Promise<PostRefundResult> {
    const refundId = sanitizeId(input.refundId, "refundId");
    const txId = refundTransactionId(input.provider, refundId);
    const payKey = input.paymentId ? paymentIndexKey(input.provider, input.paymentId) : null;

    return this.store.runTransaction(async (tx) => {
      const paymentIndex = payKey ? await tx.getPaymentIndex(payKey) : null;
      const resolvedOrderId = input.orderId
        ? sanitizeId(input.orderId, "orderId")
        : paymentIndex?.orderId;

      if (!resolvedOrderId) {
        throw new WalletLedgerError("order_not_found", "Cannot locate billing order for refund.");
      }

      const order = await tx.getOrder(resolvedOrderId);
      if (!order) {
        throw new WalletLedgerError("order_not_found", `Billing order "${resolvedOrderId}" was not found.`);
      }
      if (order.provider !== input.provider) {
        throw new WalletLedgerError("payment_replay_mismatch", "Refund provider does not match order.");
      }

      const [walletExisting, entitlementExisting, existingRefundTx] = await Promise.all([
        tx.getWallet(order.ownerId),
        tx.getEntitlement(order.ownerId),
        tx.getTransaction(order.ownerId, txId),
      ]);

      if (existingRefundTx) {
        return {
          alreadyProcessed: true,
          order,
          wallet: walletExisting,
          entitlement: entitlementExisting,
          transactionId: txId,
          creditsDebited: 0,
          shortfallCredits: 0,
        };
      }

      if (order.status === "refunded") {
        return {
          alreadyProcessed: true,
          order,
          wallet: walletExisting,
          entitlement: entitlementExisting,
          transactionId: txId,
          creditsDebited: 0,
          shortfallCredits: 0,
        };
      }

      const now = this.nowIso();
      const currentWallet: CreditWalletRecord = walletExisting ?? {
        ownerId: order.ownerId,
        paidCredits: 0,
        lifetimePurchased: 0,
        lifetimeSpent: 0,
        lifetimeRefunded: 0,
        version: 0,
        updatedAt: now,
      };

      const orderAmount = order.amountMinor;
      const refundAmount =
        typeof input.amountMinor === "number" && Number.isFinite(input.amountMinor) && input.amountMinor > 0
          ? Math.min(orderAmount, Math.floor(input.amountMinor))
          : orderAmount;
      const isFullRefund = refundAmount >= orderAmount;

      let creditsToReverse = 0;
      let creditsDebited = 0;
      let shortfallCredits = 0;
      let nextWallet = currentWallet;
      let nextEntitlement = entitlementExisting;

      if (order.kind === "credits" && (order.credits ?? 0) > 0) {
        const orderCredits = order.credits ?? 0;
        creditsToReverse = isFullRefund
          ? orderCredits
          : Math.max(1, Math.round((orderCredits * refundAmount) / orderAmount));
        creditsDebited = Math.min(currentWallet.paidCredits, creditsToReverse);
        shortfallCredits = Math.max(0, creditsToReverse - creditsDebited);

        nextWallet = {
          ...currentWallet,
          paidCredits: currentWallet.paidCredits - creditsDebited,
          lifetimeRefunded: currentWallet.lifetimeRefunded + creditsDebited,
          version: currentWallet.version + 1,
          lastTransactionId: txId,
          updatedAt: now,
        };
        tx.setWallet(order.ownerId, nextWallet, true);
      } else if (
        order.kind === "plan" &&
        isFullRefund &&
        entitlementExisting &&
        entitlementExisting.plan === order.plan
      ) {
        nextEntitlement = {
          ...entitlementExisting,
          plan: "free",
          status: "canceled",
          cancelAtPeriodEnd: false,
          currentPeriodEnd: now,
          updatedAt: now,
        };
        tx.setEntitlement(order.ownerId, nextEntitlement, true);
      }

      const meta = sanitizeMetadata({
        ...(input.metadata ?? {}),
        ...(input.reason ? { reason: input.reason } : {}),
        fullRefund: isFullRefund,
        requestedCredits: creditsToReverse,
        shortfallCredits,
      });

      tx.createTransaction(
        order.ownerId,
        {
          id: txId,
          ownerId: order.ownerId,
          type: "refund",
          deltaCredits: -creditsDebited,
          balanceBefore: currentWallet.paidCredits,
          balanceAfter: nextWallet.paidCredits,
          provider: input.provider,
          orderId: order.orderId,
          ...(order.paymentId || input.paymentId
            ? { paymentId: input.paymentId ?? order.paymentId }
            : {}),
          refundId,
          amountMinor: refundAmount,
          currency: input.currency ?? order.currency,
          description: `Refund for ${order.description}`,
          ...(meta ? { metadata: meta } : {}),
          createdAt: now,
        },
        true,
      );

      const nextOrder: BillingOrderRecord = {
        ...order,
        status: isFullRefund ? "refunded" : order.status,
        refundId,
        ...(isFullRefund ? { refundedAt: now } : {}),
        updatedAt: now,
      };
      tx.setOrder(nextOrder, true);

      const targetPayKey =
        payKey ?? (order.paymentId ? paymentIndexKey(input.provider, order.paymentId) : null);
      if (targetPayKey && isFullRefund) {
        const idx = paymentIndex ?? (await tx.getPaymentIndex(targetPayKey));
        if (idx) {
          tx.setPaymentIndex(
            {
              ...idx,
              status: "refunded",
              refundId,
              updatedAt: now,
            },
            true,
          );
        }
      }

      return {
        alreadyProcessed: false,
        order: nextOrder,
        wallet: order.kind === "credits" ? nextWallet : walletExisting,
        entitlement: nextEntitlement,
        transactionId: txId,
        creditsDebited,
        shortfallCredits,
      };
    });
  }

  /**
   * Atomically debits paid credits from the durable wallet, enforcing non-negative
   * balances and idempotent deduplication when `idempotencyKey` is supplied.
   */
  async spendPaidCredits(input: SpendCreditsInput): Promise<SpendCreditsResult> {
    const uid = sanitizeId(input.uid, "uid");
    const requested = assertPositiveInt(input.amount, "amount", 10_000);
    const txId = input.idempotencyKey ? spendTransactionId(input.idempotencyKey) : null;

    return this.store.runTransaction(async (tx) => {
      const [walletExisting, existingTx] = await Promise.all([
        tx.getWallet(uid),
        txId ? tx.getTransaction(uid, txId) : Promise.resolve(null),
      ]);

      if (existingTx) {
        return {
          alreadyProcessed: true,
          spent: Math.abs(existingTx.deltaCredits),
          balanceBefore: existingTx.balanceBefore,
          balanceAfter: existingTx.balanceAfter,
          transactionId: existingTx.id,
        };
      }

      const balanceBefore = walletExisting?.paidCredits ?? 0;
      if (balanceBefore <= 0 || (!input.allowPartial && balanceBefore < requested)) {
        if (input.allowPartial) {
          return {
            alreadyProcessed: false,
            spent: 0,
            balanceBefore,
            balanceAfter: balanceBefore,
            transactionId: null,
          };
        }
        throw new WalletLedgerError(
          "insufficient_credits",
          `Insufficient paid credits (requested ${requested}, available ${balanceBefore}).`,
        );
      }

      const spent = input.allowPartial ? Math.min(balanceBefore, requested) : requested;
      const balanceAfter = balanceBefore - spent;
      if (balanceAfter < 0) {
        throw new WalletLedgerError("insufficient_credits", "Paid credit balance cannot go negative.");
      }

      const now = this.nowIso();
      const finalTxId = txId ?? `spend_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const baseWallet: CreditWalletRecord = walletExisting ?? {
        ownerId: uid,
        paidCredits: 0,
        lifetimePurchased: 0,
        lifetimeSpent: 0,
        lifetimeRefunded: 0,
        version: 0,
        updatedAt: now,
      };

      const nextWallet: CreditWalletRecord = {
        ...baseWallet,
        paidCredits: balanceAfter,
        lifetimeSpent: baseWallet.lifetimeSpent + spent,
        version: baseWallet.version + 1,
        lastTransactionId: finalTxId,
        updatedAt: now,
      };

      const meta = sanitizeMetadata(input.metadata);
      tx.setWallet(uid, nextWallet, true);
      tx.createTransaction(
        uid,
        {
          id: finalTxId,
          ownerId: uid,
          type: "spend",
          deltaCredits: -spent,
          balanceBefore,
          balanceAfter,
          provider: "system",
          ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
          description: (input.description ?? "AI credit usage").slice(0, 160),
          ...(meta ? { metadata: meta } : {}),
          createdAt: now,
        },
        true,
      );

      return {
        alreadyProcessed: false,
        spent,
        balanceBefore,
        balanceAfter,
        transactionId: finalTxId,
      };
    });
  }

  /**
   * Synchronizes subscription entitlement state durably to Firestore so plan
   * checks survive server restarts and multiple instances.
   */
  async syncPlanEntitlement(input: SyncEntitlementInput): Promise<DurableEntitlementRecord> {
    const uid = sanitizeId(input.uid, "uid");
    const now = this.nowIso();
    const record: DurableEntitlementRecord = {
      ownerId: uid,
      plan: input.status === "active" || input.status === "trialing" ? input.plan : "free",
      status: input.status,
      ...(input.interval ? { interval: input.interval } : {}),
      ...(input.currency ? { currency: input.currency } : {}),
      ...(input.currentPeriodEnd ? { currentPeriodEnd: input.currentPeriodEnd } : {}),
      ...(typeof input.cancelAtPeriodEnd === "boolean"
        ? { cancelAtPeriodEnd: input.cancelAtPeriodEnd }
        : {}),
      updatedAt: now,
    };

    return this.store.runTransaction(async (tx) => {
      tx.setEntitlement(uid, record, true);
      return record;
    });
  }

  async getWalletBalance(uid: string): Promise<number> {
    if (this.store.getWallet) {
      const wallet = await this.store.getWallet(uid);
      return Math.max(0, wallet?.paidCredits ?? 0);
    }
    return this.store.runTransaction(async (tx) => Math.max(0, (await tx.getWallet(uid))?.paidCredits ?? 0));
  }

  async getEntitlement(uid: string): Promise<DurableEntitlementRecord | null> {
    if (this.store.getEntitlement) {
      return this.store.getEntitlement(uid);
    }
    return this.store.runTransaction(async (tx) => tx.getEntitlement(uid));
  }
}

/* ------------------------------------------------------------------ */
/*  Optimistic-concurrency in-memory store (for automated tests only)  */
/* ------------------------------------------------------------------ */

interface VersionedEntry<T> {
  value: T;
  version: number;
}

export interface InMemoryWalletStore extends WalletTransactionStore {
  snapshot(): {
    wallets: Map<string, CreditWalletRecord>;
    transactions: Map<string, WalletTransactionRecord>;
    orders: Map<string, BillingOrderRecord>;
    paymentIndexes: Map<string, BillingPaymentIndexRecord>;
    entitlements: Map<string, DurableEntitlementRecord>;
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Simulates Firestore serializable optimistic-concurrency transactions with
 * async yield points so concurrent callers genuinely contend, abort, and retry.
 */
export function createInMemoryWalletStore(): InMemoryWalletStore {
  const docs = new Map<string, VersionedEntry<unknown>>();
  let globalVersion = 0;

  const walletKey = (uid: string) => `users/${uid}/wallet/current`;
  const txKey = (uid: string, txId: string) => `users/${uid}/walletTransactions/${txId}`;
  const orderKey = (orderId: string) => `billingOrders/${orderId}`;
  const payKey = (k: string) => `billingPayments/${k}`;
  const entKey = (uid: string) => `users/${uid}/entitlements/current`;

  const readDoc = <T>(key: string, readVersions: Map<string, number>): T | null => {
    const entry = docs.get(key);
    readVersions.set(key, entry?.version ?? 0);
    return entry ? clone(entry.value as T) : null;
  };

  return {
    async runTransaction<T>(fn: (tx: WalletTransactionContext) => Promise<T>): Promise<T> {
      const maxAttempts = 20;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const readVersions = new Map<string, number>();
        const writes = new Map<string, { value: unknown; mustNotExist: boolean }>();

        const ctx: WalletTransactionContext = {
          async getWallet(uid) {
            await Promise.resolve();
            return readDoc<CreditWalletRecord>(walletKey(uid), readVersions);
          },
          async getTransaction(uid, id) {
            await Promise.resolve();
            return readDoc<WalletTransactionRecord>(txKey(uid, id), readVersions);
          },
          async getOrder(orderId) {
            await Promise.resolve();
            return readDoc<BillingOrderRecord>(orderKey(orderId), readVersions);
          },
          async getPaymentIndex(k) {
            await Promise.resolve();
            return readDoc<BillingPaymentIndexRecord>(payKey(k), readVersions);
          },
          async getEntitlement(uid) {
            await Promise.resolve();
            return readDoc<DurableEntitlementRecord>(entKey(uid), readVersions);
          },
          setWallet(uid, record) {
            writes.set(walletKey(uid), { value: clone(record), mustNotExist: false });
          },
          createTransaction(uid, record) {
            writes.set(txKey(uid, record.id), { value: clone(record), mustNotExist: true });
          },
          createOrder(record) {
            writes.set(orderKey(record.orderId), { value: clone(record), mustNotExist: true });
          },
          setOrder(record) {
            writes.set(orderKey(record.orderId), { value: clone(record), mustNotExist: false });
          },
          createPaymentIndex(record) {
            writes.set(payKey(record.paymentKey), { value: clone(record), mustNotExist: true });
          },
          setPaymentIndex(record) {
            writes.set(payKey(record.paymentKey), { value: clone(record), mustNotExist: false });
          },
          setEntitlement(uid, record) {
            writes.set(entKey(uid), { value: clone(record), mustNotExist: false });
          },
        };

        const result = await fn(ctx);
        // Yield once before commit to encourage genuine race overlap in tests.
        await Promise.resolve();

        let conflicted = false;
        for (const [key, versionSeen] of readVersions.entries()) {
          const currentVersion = docs.get(key)?.version ?? 0;
          if (currentVersion !== versionSeen) {
            conflicted = true;
            break;
          }
        }
        if (!conflicted) {
          for (const [key, write] of writes.entries()) {
            if (write.mustNotExist && docs.has(key)) {
              conflicted = true;
              break;
            }
          }
        }

        if (conflicted) {
          if (attempt === maxAttempts) {
            throw new WalletLedgerError("conflict", "Transaction aborted after repeated contention.");
          }
          continue;
        }

        if (writes.size > 0) {
          globalVersion += 1;
          for (const [key, write] of writes.entries()) {
            docs.set(key, { value: write.value, version: globalVersion });
          }
        }
        return result;
      }

      throw new WalletLedgerError("conflict", "Transaction failed to commit.");
    },

    async getWallet(uid) {
      const entry = docs.get(walletKey(uid));
      return entry ? clone(entry.value as CreditWalletRecord) : null;
    },

    async getEntitlement(uid) {
      const entry = docs.get(entKey(uid));
      return entry ? clone(entry.value as DurableEntitlementRecord) : null;
    },

    snapshot() {
      const wallets = new Map<string, CreditWalletRecord>();
      const transactions = new Map<string, WalletTransactionRecord>();
      const orders = new Map<string, BillingOrderRecord>();
      const paymentIndexes = new Map<string, BillingPaymentIndexRecord>();
      const entitlements = new Map<string, DurableEntitlementRecord>();

      for (const [key, entry] of docs.entries()) {
        if (key.includes("/wallet/current")) wallets.set(key, clone(entry.value as CreditWalletRecord));
        else if (key.includes("/walletTransactions/")) {
          transactions.set(key, clone(entry.value as WalletTransactionRecord));
        } else if (key.startsWith("billingOrders/")) {
          orders.set(key, clone(entry.value as BillingOrderRecord));
        } else if (key.startsWith("billingPayments/")) {
          paymentIndexes.set(key, clone(entry.value as BillingPaymentIndexRecord));
        } else if (key.includes("/entitlements/current")) {
          entitlements.set(key, clone(entry.value as DurableEntitlementRecord));
        }
      }

      return { wallets, transactions, orders, paymentIndexes, entitlements };
    },
  };
}
