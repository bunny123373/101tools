"use client";

import type { User } from "firebase/auth";
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { db } from "./client";
import {
  CREDIT_PACK_MAP,
  PLAN_PRICING,
  isBillingInterval,
  isCreditPackId,
  isPaidPlanId,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "@/lib/billing/catalog";
import {
  UPI_INSTRUCTIONS_MAX,
  UPI_PAYEE_NAME_MAX,
  UPI_PAYEE_NAME_MIN,
  UPI_NOTE_MAX,
  hasDirectUpiMethod,
  isValidUpiQrDataUrl,
  isValidUpiVpa,
  isValidUtr,
  upiPaymentDocId,
  type DirectUpiConfig,
  type UpiPaymentRecord,
  type UpiPaymentStatus,
} from "@/lib/billing/upi-direct";

const UPI_CONFIG_DOC = () => doc(db, "adminSettings", "upiConfig");
const UPI_PAYMENTS_COL = () => collection(db, "upiPayments");

function toIsoMaybe(value: unknown): string | undefined {
  if (value && typeof value === "object" && "toDate" in value && typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().toISOString();
  }
  return undefined;
}

function parsePaymentStatus(raw: unknown): UpiPaymentStatus {
  if (raw === "approved" || raw === "rejected") return raw;
  return "pending";
}

function parseUpiPaymentDoc(id: string, data: Record<string, unknown>): UpiPaymentRecord | null {
  const ownerId = typeof data.ownerId === "string" ? data.ownerId : "";
  const payerEmail = typeof data.payerEmail === "string" ? data.payerEmail : "";
  const kind = data.kind === "credits" ? "credits" : data.kind === "plan" ? "plan" : null;
  const amountMinor = typeof data.amountMinor === "number" ? data.amountMinor : 0;
  const utr = typeof data.utr === "string" ? data.utr : "";
  if (!ownerId || !kind || !utr) return null;

  return {
    id,
    ownerId,
    payerEmail,
    kind,
    plan: isPaidPlanId(data.plan) ? data.plan : undefined,
    interval: isBillingInterval(data.interval) ? data.interval : undefined,
    packId: isCreditPackId(data.packId) ? data.packId : undefined,
    credits: typeof data.credits === "number" ? data.credits : undefined,
    amountMinor,
    currency: "INR",
    utr,
    payerNote: typeof data.payerNote === "string" ? data.payerNote : undefined,
    status: parsePaymentStatus(data.status),
    adminNote: typeof data.adminNote === "string" ? data.adminNote : undefined,
    reviewedBy: typeof data.reviewedBy === "string" ? data.reviewedBy : undefined,
    reviewedAt: toIsoMaybe(data.reviewedAt),
    createdAt: toIsoMaybe(data.createdAt) ?? new Date().toISOString(),
    updatedAt: toIsoMaybe(data.updatedAt) ?? new Date().toISOString(),
  };
}

function sortNewestFirst(rows: UpiPaymentRecord[]): UpiPaymentRecord[] {
  return [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function getDirectUpiConfig(): Promise<DirectUpiConfig | null> {
  try {
    const snap = await getDoc(UPI_CONFIG_DOC());
    if (!snap.exists()) return null;
    const data = snap.data();
    const rawVpa = typeof data.vpa === "string" ? data.vpa.trim() : "";
    const rawQr = typeof data.qrImageDataUrl === "string" ? data.qrImageDataUrl.trim() : "";
    const payeeName = typeof data.payeeName === "string" ? data.payeeName.trim() : "";
    const vpa = rawVpa && isValidUpiVpa(rawVpa) ? rawVpa : undefined;
    const qrImageDataUrl = rawQr && isValidUpiQrDataUrl(rawQr) ? rawQr : undefined;
    if ((!vpa && !qrImageDataUrl) || payeeName.length < UPI_PAYEE_NAME_MIN) return null;
    return {
      enabled: data.enabled === true,
      vpa,
      qrImageDataUrl,
      payeeName,
      instructions: typeof data.instructions === "string" ? data.instructions : undefined,
      updatedBy: typeof data.updatedBy === "string" ? data.updatedBy : undefined,
      updatedAt: toIsoMaybe(data.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function saveDirectUpiConfig(
  adminUser: User,
  input: {
    enabled: boolean;
    vpa?: string;
    qrImageDataUrl?: string;
    payeeName: string;
    instructions?: string;
  },
): Promise<DirectUpiConfig> {
  const vpa = input.vpa?.trim() || "";
  const qrImageDataUrl = input.qrImageDataUrl?.trim() || "";
  const payeeName = input.payeeName.trim().slice(0, UPI_PAYEE_NAME_MAX);
  const instructions = input.instructions?.trim().slice(0, UPI_INSTRUCTIONS_MAX);

  if (vpa && !isValidUpiVpa(vpa)) {
    throw new Error("Enter a valid UPI ID (for example: yourname@okicici or 9876543210@ybl).");
  }
  if (qrImageDataUrl && !isValidUpiQrDataUrl(qrImageDataUrl)) {
    throw new Error("QR code must be a PNG, JPG, or WebP image under 250 KB.");
  }
  const candidate: DirectUpiConfig = {
    enabled: true,
    vpa: vpa || undefined,
    qrImageDataUrl: qrImageDataUrl || undefined,
    payeeName,
  };
  if (!hasDirectUpiMethod(candidate)) {
    throw new Error("Add at least a UPI ID or upload a QR code image.");
  }
  if (payeeName.length < UPI_PAYEE_NAME_MIN) {
    throw new Error("Payee name must be at least 2 characters.");
  }

  const ref = UPI_CONFIG_DOC();
  const existing = await getDoc(ref);
  const basePayload: Record<string, unknown> = {
    enabled: input.enabled,
    payeeName,
    updatedBy: adminUser.uid,
    updatedAt: serverTimestamp(),
  };

  if (vpa) {
    basePayload.vpa = vpa;
  } else if (existing.exists()) {
    basePayload.vpa = deleteField();
  }

  if (qrImageDataUrl) {
    basePayload.qrImageDataUrl = qrImageDataUrl;
  } else if (existing.exists()) {
    basePayload.qrImageDataUrl = deleteField();
  }

  if (instructions) {
    basePayload.instructions = instructions;
  } else if (existing.exists()) {
    basePayload.instructions = deleteField();
  }

  if (existing.exists()) {
    await updateDoc(ref, basePayload);
  } else {
    await setDoc(ref, basePayload);
  }

  return {
    enabled: input.enabled,
    vpa: vpa || undefined,
    qrImageDataUrl: qrImageDataUrl || undefined,
    payeeName,
    instructions: instructions || undefined,
    updatedBy: adminUser.uid,
    updatedAt: new Date().toISOString(),
  };
}

export type UpiClaimInput =
  | { kind: "plan"; plan: PaidPlanId; interval: BillingInterval; utr: string; payerNote?: string }
  | { kind: "credits"; packId: CreditPackId; utr: string; payerNote?: string };

export async function submitUpiPaymentClaim(
  user: User,
  input: UpiClaimInput,
): Promise<UpiPaymentRecord> {
  const utr = input.utr.trim();
  if (!isValidUtr(utr)) {
    throw new Error("Enter the exact 12-digit numeric UTR / UPI Reference ID from your payment app.");
  }
  const email = (user.email ?? "").trim().slice(0, 254);
  if (email.length < 3) {
    throw new Error("A verified email address is required to submit a UPI payment reference.");
  }
  const payerNote = input.payerNote?.trim().slice(0, UPI_NOTE_MAX);
  const paymentId = upiPaymentDocId(utr);
  const ref = doc(db, "upiPayments", paymentId);

  let amountMinor = 0;
  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    payerEmail: email,
    kind: input.kind,
    currency: "INR",
    utr,
    status: "pending",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.kind === "plan") {
    const price = PLAN_PRICING[input.plan][ "INR" ];
    amountMinor = input.interval === "yearly" ? price.yearlyMinor : price.monthlyMinor;
    payload.plan = input.plan;
    payload.interval = input.interval;
  } else {
    const pack = CREDIT_PACK_MAP[input.packId];
    amountMinor = pack.priceMinor.INR;
    payload.packId = pack.id;
    payload.credits = pack.credits;
  }
  payload.amountMinor = amountMinor;
  if (payerNote) {
    payload.payerNote = payerNote;
  }

  try {
    await setDoc(ref, payload);
  } catch (error) {
    const code = (error as { code?: string })?.code ?? "";
    if (code === "already-exists" || code === "permission-denied") {
      throw new Error(
        "This 12-digit UTR could not be submitted (it may already be on file, or your email is not verified yet).",
      );
    }
    throw new Error("Could not submit your UPI reference right now. Please try again.");
  }

  const nowIso = new Date().toISOString();
  return {
    id: paymentId,
    ownerId: user.uid,
    payerEmail: email,
    kind: input.kind,
    plan: input.kind === "plan" ? input.plan : undefined,
    interval: input.kind === "plan" ? input.interval : undefined,
    packId: input.kind === "credits" ? input.packId : undefined,
    credits: input.kind === "credits" ? CREDIT_PACK_MAP[input.packId].credits : undefined,
    amountMinor,
    currency: "INR",
    utr,
    payerNote: payerNote || undefined,
    status: "pending",
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function listUserUpiPayments(uid: string): Promise<UpiPaymentRecord[]> {
  try {
    const q = query(UPI_PAYMENTS_COL(), where("ownerId", "==", uid), limit(25));
    const snap = await getDocs(q);
    const rows: UpiPaymentRecord[] = [];
    for (const d of snap.docs) {
      const parsed = parseUpiPaymentDoc(d.id, d.data() as Record<string, unknown>);
      if (parsed) rows.push(parsed);
    }
    return sortNewestFirst(rows);
  } catch {
    return [];
  }
}

export async function listAllUpiPaymentsAdmin(): Promise<UpiPaymentRecord[]> {
  const q = query(UPI_PAYMENTS_COL(), limit(100));
  const snap = await getDocs(q);
  const rows: UpiPaymentRecord[] = [];
  for (const d of snap.docs) {
    const parsed = parseUpiPaymentDoc(d.id, d.data() as Record<string, unknown>);
    if (parsed) rows.push(parsed);
  }
  return sortNewestFirst(rows);
}

export async function approveUpiPaymentAdmin(
  adminUser: User,
  payment: UpiPaymentRecord,
  adminNote?: string,
): Promise<void> {
  const cleanNote = adminNote?.trim().slice(0, UPI_NOTE_MAX);
  const paymentRef = doc(db, "upiPayments", payment.id);

  const paymentUpdate: Record<string, unknown> = {
    status: "approved",
    reviewedBy: adminUser.uid,
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanNote) {
    paymentUpdate.adminNote = cleanNote;
  }

  const batch = writeBatch(db);
  batch.update(paymentRef, paymentUpdate);

  if (payment.kind === "plan" && payment.plan) {
    const entRef = doc(db, "users", payment.ownerId, "entitlements", "current");
    const interval: BillingInterval = payment.interval === "yearly" ? "yearly" : "monthly";
    const durationDays = interval === "yearly" ? 365 : 30;
    const periodEnd = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

    batch.set(entRef, {
      ownerId: payment.ownerId,
      plan: payment.plan,
      status: "active",
      interval,
      currency: "INR",
      currentPeriodEnd: periodEnd,
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
}

export async function rejectUpiPaymentAdmin(
  adminUser: User,
  payment: UpiPaymentRecord,
  adminNote?: string,
): Promise<void> {
  const cleanNote = adminNote?.trim().slice(0, UPI_NOTE_MAX);
  const paymentRef = doc(db, "upiPayments", payment.id);
  const payload: Record<string, unknown> = {
    status: "rejected",
    reviewedBy: adminUser.uid,
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanNote) {
    payload.adminNote = cleanNote;
  }
  await updateDoc(paymentRef, payload);
}
