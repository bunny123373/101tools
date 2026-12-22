"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { User } from "firebase/auth";
import QRCode from "qrcode";
import { Check, Copy, Download, ExternalLink, QrCode, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CREDIT_PACK_MAP,
  PLAN_PRICING,
  formatMoney,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "@/lib/billing/catalog";
import {
  UPI_NOTE_MAX,
  buildUpiPaymentUri,
  formatUpiItemLabel,
  isValidUpiQrDataUrl,
  isValidUpiVpa,
  isValidUtr,
  sanitizeUtr,
  type DirectUpiConfig,
  type UpiPaymentRecord,
} from "@/lib/billing/upi-direct";
import { submitUpiPaymentClaim } from "@/lib/firebase/upi";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";

export type DirectUpiSelection =
  | { kind: "plan"; plan: PaidPlanId; interval: BillingInterval }
  | { kind: "credits"; packId: CreditPackId };

export interface DirectUpiDialogProps {
  open: boolean;
  onClose: () => void;
  user: User;
  config: DirectUpiConfig;
  selection: DirectUpiSelection | null;
  onSubmitted: (record: UpiPaymentRecord) => void;
}

export function DirectUpiDialog({
  open,
  onClose,
  user,
  config,
  selection,
  onSubmitted,
}: DirectUpiDialogProps) {
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [qrError, setQrError] = React.useState<string | null>(null);
  const [qrMode, setQrMode] = React.useState<"admin" | "auto">("admin");
  const [copiedVpa, setCopiedVpa] = React.useState(false);
  const [utr, setUtr] = React.useState("");
  const [payerNote, setPayerNote] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const hasVpa = Boolean(config.vpa && isValidUpiVpa(config.vpa));
  const hasAdminQr = Boolean(config.qrImageDataUrl && isValidUpiQrDataUrl(config.qrImageDataUrl));
  const showToggle = hasVpa && hasAdminQr;
  const activeQrMode: "admin" | "auto" = hasAdminQr && (!hasVpa || qrMode === "admin") ? "admin" : "auto";

  const amountMinor = React.useMemo(() => {
    if (!selection) return 0;
    if (selection.kind === "plan") {
      const price = PLAN_PRICING[selection.plan].INR;
      return selection.interval === "yearly" ? price.yearlyMinor : price.monthlyMinor;
    }
    return CREDIT_PACK_MAP[selection.packId].priceMinor.INR;
  }, [selection]);

  const itemLabel = React.useMemo(() => {
    if (!selection) return "";
    if (selection.kind === "plan") {
      return formatUpiItemLabel({
        kind: "plan",
        plan: selection.plan,
        interval: selection.interval,
      });
    }
    const pack = CREDIT_PACK_MAP[selection.packId];
    return formatUpiItemLabel({
      kind: "credits",
      packId: pack.id,
      credits: pack.credits,
    });
  }, [selection]);

  const upiUri = React.useMemo(() => {
    if (!open || !selection || !amountMinor || !config.vpa || !hasVpa) return "";
    try {
      return buildUpiPaymentUri({
        vpa: config.vpa,
        payeeName: config.payeeName,
        amountMinor,
      });
    } catch {
      return "";
    }
  }, [open, selection, amountMinor, config.vpa, config.payeeName, hasVpa]);

  React.useEffect(() => {
    if (!open) return;
    setQrMode(hasAdminQr ? "admin" : "auto");
    setUtr("");
    setPayerNote("");
    setFormError(null);
    setCopiedVpa(false);
  }, [open, selection, hasAdminQr]);

  React.useEffect(() => {
    if (!open || !upiUri) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    setQrError(null);
    QRCode.toDataURL(upiUri, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#111111", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrError("Could not render QR image. Copy the UPI ID below instead.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, upiUri]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  React.useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!mounted || !open || !selection) return null;

  const activeQrImage =
    activeQrMode === "admin" && config.qrImageDataUrl ? config.qrImageDataUrl : qrDataUrl;

  const downloadQr = () => {
    if (!activeQrImage) return;
    const link = document.createElement("a");
    link.href = activeQrImage;
    link.download = `upi-qr-${Math.round(amountMinor / 100)}inr.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const copyVpa = async () => {
    if (!config.vpa) return;
    try {
      await navigator.clipboard.writeText(config.vpa);
      setCopiedVpa(true);
      toast.success("UPI ID copied", config.vpa);
      window.setTimeout(() => setCopiedVpa(false), 1800);
    } catch {
      toast.info("Copy manually", config.vpa);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!isValidUtr(utr)) {
      setFormError("Enter the exact 12-digit numeric UTR / UPI Reference ID from your UPI app.");
      return;
    }

    setSubmitting(true);
    try {
      const record = await submitUpiPaymentClaim(
        user,
        selection.kind === "plan"
          ? {
              kind: "plan",
              plan: selection.plan,
              interval: selection.interval,
              utr,
              payerNote: payerNote.trim() || undefined,
            }
          : {
              kind: "credits",
              packId: selection.packId,
              utr,
              payerNote: payerNote.trim() || undefined,
            },
      );
      toast.success(
        "UPI reference submitted",
        `UTR ${record.utr} is pending admin verification. No duplicate submission allowed.`,
      );
      onSubmitted(record);
      onClose();
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Could not submit your UPI payment reference.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="direct-upi-dialog-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-500">
              <QrCode className="size-3.5" aria-hidden="true" />
              Direct UPI · Zero gateway fees
            </p>
            <h2
              id="direct-upi-dialog-title"
              className="mt-1 text-lg font-semibold tracking-[-0.02em] text-[var(--text-ink)]"
            >
              Pay {formatMoney(amountMinor, "INR")} via any UPI app
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{itemLabel}</p>
          </div>
          <button
            type="button"
            aria-label="Close UPI payment dialog"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex size-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {showToggle ? (
          <div className="mt-4 inline-flex items-center gap-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-1">
            {(
              [
                { value: "admin", label: "Admin QR" },
                { value: "auto", label: `Auto QR (${formatMoney(amountMinor, "INR")})` },
              ] as const
            ).map((tab) => {
              const active = activeQrMode === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setQrMode(tab.value)}
                  className={cn(
                    "h-7 rounded-md px-2.5 text-[11px] font-semibold transition-colors",
                    active
                      ? "bg-brand-500 text-white"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-4 flex flex-col items-center gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 sm:flex-row sm:items-start">
          <div className="flex size-[184px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-2 shadow-sm">
            {activeQrMode === "admin" && config.qrImageDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={config.qrImageDataUrl}
                alt={`Payment QR code for ${config.payeeName}`}
                className="size-full object-contain"
              />
            ) : qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt={`UPI QR code to pay ${formatMoney(amountMinor, "INR")} to ${config.payeeName}`}
                className="size-full object-contain"
              />
            ) : qrError ? (
              <p className="px-2 text-center text-[11px] text-neutral-600">{qrError}</p>
            ) : (
              <p className="text-xs text-neutral-500">Generating QR…</p>
            )}
          </div>

          <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Payee
              </p>
              <p className="mt-0.5 truncate text-sm font-semibold text-[var(--text-ink)]">
                {config.payeeName}
              </p>
            </div>

            {hasVpa && config.vpa ? (
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  UPI ID
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-ink)]">
                    {config.vpa}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyVpa()}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)]"
                  >
                    {copiedVpa ? (
                      <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    {copiedVpa ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            ) : (
              <p className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2 text-[12px] text-[var(--text-muted)]">
                Scan the admin&apos;s QR code above and enter exactly{" "}
                <strong className="font-mono text-[var(--text-ink)]">
                  {formatMoney(amountMinor, "INR")}
                </strong>
                .
              </p>
            )}

            {activeQrImage ? (
              <button
                type="button"
                onClick={downloadQr}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)]"
              >
                <Download className="size-3.5" aria-hidden="true" />
                Save QR (upload inside UPI app)
              </button>
            ) : null}

            {upiUri ? (
              <div className="space-y-1.5">
                <a
                  href={upiUri}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-semibold text-white transition-colors hover:bg-brand-600"
                >
                  Open UPI App (GPay / PhonePe / Paytm)
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
                <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                  If PhonePe or GPay declines the app link for security reasons, copy the UPI ID
                  above or tap <strong>Save QR</strong> and scan it from your UPI app&apos;s gallery.
                </p>
              </div>
            ) : null}

            {config.instructions ? (
              <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                {config.instructions}
              </p>
            ) : null}
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="upi-utr-input"
              className="block text-xs font-semibold text-[var(--text-ink)]"
            >
              12-digit UTR / UPI Reference Number
            </label>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              After paying {formatMoney(amountMinor, "INR")}, paste the 12-digit numeric reference
              shown on your Google Pay / PhonePe / Paytm / BHIM receipt.
            </p>
            <input
              id="upi-utr-input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              required
              maxLength={12}
              value={utr}
              onChange={(e) => setUtr(sanitizeUtr(e.target.value))}
              placeholder="e.g. 412345678901"
              className="mt-1.5 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 font-mono text-sm tracking-[0.06em] text-[var(--text-ink)] placeholder:text-[var(--text-muted)]/60 focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="upi-note-input"
              className="block text-xs font-medium text-[var(--text-ink)]"
            >
              Note (optional)
            </label>
            <input
              id="upi-note-input"
              type="text"
              maxLength={UPI_NOTE_MAX}
              value={payerNote}
              onChange={(e) => setPayerNote(e.target.value)}
              placeholder="Name or UPI app used (e.g. PhonePe)"
              className="mt-1 h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-muted)]/60 focus:border-brand-500 focus:outline-none"
            />
          </div>

          {formError ? (
            <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
              {formError}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <ShieldCheck className="size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
              Unlocks once admin verifies your UTR
            </p>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" disabled={submitting} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submitting}>
                Submit UTR
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
