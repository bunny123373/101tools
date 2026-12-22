import {
  CREDIT_PACK_MAP,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "./catalog";

/** Matches `firestore.rules` `isValidDirectUpiConfig` and `firebase-blueprint.json` verbatim. */
export const UPI_VPA_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
export const UPI_QR_DATA_URL_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
export const UPI_QR_DATA_URL_MAX = 260_000;
export const UPI_UTR_RE = /^[0-9]{12}$/;
export const UPI_PAYEE_NAME_MIN = 2;
export const UPI_PAYEE_NAME_MAX = 80;
export const UPI_INSTRUCTIONS_MAX = 240;
export const UPI_NOTE_MAX = 160;

export type UpiPaymentStatus = "pending" | "approved" | "rejected";
export type UpiPaymentKind = "plan" | "credits";

export interface DirectUpiConfig {
  enabled: boolean;
  vpa?: string;
  qrImageDataUrl?: string;
  payeeName: string;
  instructions?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface UpiPaymentRecord {
  id: string;
  ownerId: string;
  payerEmail: string;
  kind: UpiPaymentKind;
  plan?: PaidPlanId;
  interval?: BillingInterval;
  packId?: CreditPackId;
  credits?: number;
  amountMinor: number;
  currency: "INR";
  utr: string;
  payerNote?: string;
  status: UpiPaymentStatus;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export function upiPaymentDocId(utr: string): string {
  return `utr_${utr}`;
}

export function sanitizeUtr(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 12);
}

export function isValidUpiVpa(vpa: string): boolean {
  const trimmed = vpa.trim();
  return trimmed.length >= 5 && trimmed.length <= 256 && UPI_VPA_RE.test(trimmed);
}

export function isValidUpiQrDataUrl(dataUrl: string): boolean {
  const trimmed = dataUrl.trim();
  return (
    trimmed.length >= 24 &&
    trimmed.length <= UPI_QR_DATA_URL_MAX &&
    UPI_QR_DATA_URL_RE.test(trimmed)
  );
}

export function hasDirectUpiMethod(config: DirectUpiConfig | null | undefined): boolean {
  if (!config || !config.enabled) return false;
  const hasVpa = typeof config.vpa === "string" && isValidUpiVpa(config.vpa);
  const hasQr = typeof config.qrImageDataUrl === "string" && isValidUpiQrDataUrl(config.qrImageDataUrl);
  return hasVpa || hasQr;
}

export function isValidUtr(utr: string): boolean {
  return UPI_UTR_RE.test(utr.trim());
}

/**
 * Builds an NPCI-compatible `upi://pay` URI for personal and merchant VPAs.
 *
 * Intentionally omits unsigned merchant parameters (`tr`, `mc`, `sign`) and
 * keeps `@` literal with `%20` spaces (not `+`), which avoids security declines
 * triggered by PhonePe and Google Pay on browser-launched UPI links.
 */
export function buildUpiPaymentUri(params: {
  vpa: string;
  payeeName: string;
  amountMinor?: number;
  transactionNote?: string;
}): string {
  const cleanVpa = params.vpa.trim();
  if (!isValidUpiVpa(cleanVpa)) {
    throw new Error("Invalid UPI ID format.");
  }
  const cleanName =
    params.payeeName
      .replace(/[^a-zA-Z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, UPI_PAYEE_NAME_MAX) || "Payee";

  const parts: string[] = [
    `pa=${cleanVpa}`,
    `pn=${encodeURIComponent(cleanName)}`,
  ];

  if (typeof params.amountMinor === "number" && Number.isFinite(params.amountMinor) && params.amountMinor > 0) {
    const amountMajor = (Math.max(100, Math.round(params.amountMinor)) / 100).toFixed(2);
    parts.push(`am=${amountMajor}`);
  }

  parts.push("cu=INR");

  if (params.transactionNote) {
    const cleanNote = params.transactionNote
      .replace(/[^a-zA-Z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
    if (cleanNote) {
      parts.push(`tn=${encodeURIComponent(cleanNote)}`);
    }
  }

  return `upi://pay?${parts.join("&")}`;
}

export function formatUpiItemLabel(item: {
  kind: UpiPaymentKind;
  plan?: PaidPlanId;
  interval?: BillingInterval;
  packId?: CreditPackId;
  credits?: number;
}): string {
  if (item.kind === "credits") {
    const pack = item.packId ? CREDIT_PACK_MAP[item.packId] : null;
    const count = item.credits ?? pack?.credits ?? 0;
    return `${pack?.name ?? "Credit pack"} (${count.toLocaleString()} credits)`;
  }
  const planName = item.plan === "business" ? "Business" : "Pro";
  const intervalLabel = item.interval === "yearly" ? "Yearly" : "Monthly";
  return `${planName} plan (${intervalLabel})`;
}
