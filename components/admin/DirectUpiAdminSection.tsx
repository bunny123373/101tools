"use client";

import * as React from "react";
import { Check, CheckCircle2, Copy, LogIn, QrCode, RefreshCw, Trash2, Upload, XCircle } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Callout } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { formatMoney } from "@/lib/billing/catalog";
import {
  UPI_INSTRUCTIONS_MAX,
  UPI_PAYEE_NAME_MAX,
  UPI_QR_DATA_URL_MAX,
  formatUpiItemLabel,
  isValidUpiQrDataUrl,
  isValidUpiVpa,
  type UpiPaymentRecord,
} from "@/lib/billing/upi-direct";
import {
  approveUpiPaymentAdmin,
  getDirectUpiConfig,
  listAllUpiPaymentsAdmin,
  rejectUpiPaymentAdmin,
  saveDirectUpiConfig,
} from "@/lib/firebase/upi";
import { formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";

const ALLOWED_QR_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_QR_FILE_BYTES = 5 * 1024 * 1024;
const MAX_QR_DIMENSION_PX = 560;

async function compressQrImageToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_QR_MIME_TYPES.has(file.type)) {
    throw new Error("Upload a PNG, JPG, or WebP QR code image (SVG is not allowed).");
  }
  if (file.size > MAX_QR_FILE_BYTES) {
    throw new Error("QR code image must be smaller than 5 MB.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read this image file."));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_QR_DIMENSION_PX / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 300) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 300) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not process QR image in this browser.");
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const candidates = [
      canvas.toDataURL("image/png"),
      canvas.toDataURL("image/webp", 0.88),
      canvas.toDataURL("image/webp", 0.78),
      canvas.toDataURL("image/jpeg", 0.86),
      canvas.toDataURL("image/jpeg", 0.72),
    ];
    for (const candidate of candidates) {
      if (candidate.length <= UPI_QR_DATA_URL_MAX && isValidUpiQrDataUrl(candidate)) {
        return candidate;
      }
    }
    throw new Error("Could not compress this QR image below 250 KB. Try cropping tightly around the QR square.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

type StatusFilter = "pending" | "all" | "approved" | "rejected";

export function DirectUpiAdminSection() {
  const { user, authReady, signIn, signingIn } = useAuth();

  const [enabled, setEnabled] = React.useState(true);
  const [vpa, setVpa] = React.useState("");
  const [qrImageDataUrl, setQrImageDataUrl] = React.useState<string>("");
  const [uploadingQr, setUploadingQr] = React.useState(false);
  const [payeeName, setPayeeName] = React.useState("Balu Tools");
  const [instructions, setInstructions] = React.useState("");
  const [savingConfig, setSavingConfig] = React.useState(false);
  const [configError, setConfigError] = React.useState<string | null>(null);
  const [hasSavedConfig, setHasSavedConfig] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [claims, setClaims] = React.useState<UpiPaymentRecord[]>([]);
  const [loadingClaims, setLoadingClaims] = React.useState(false);
  const [claimsError, setClaimsError] = React.useState<string | null>(null);
  const [denied, setDenied] = React.useState(false);
  const [filter, setFilter] = React.useState<StatusFilter>("pending");
  const [actingId, setActingId] = React.useState<string | null>(null);
  const [copiedUtr, setCopiedUtr] = React.useState<string | null>(null);
  const [adminNotes, setAdminNotes] = React.useState<Record<string, string>>({});

  const loadAll = React.useCallback(async () => {
    if (!authReady || !user || !user.emailVerified) {
      setClaims([]);
      setDenied(false);
      setClaimsError(null);
      return;
    }

    setLoadingClaims(true);
    setClaimsError(null);
    setDenied(false);
    try {
      const [cfg, rows] = await Promise.all([getDirectUpiConfig(), listAllUpiPaymentsAdmin()]);
      if (cfg) {
        setHasSavedConfig(true);
        setEnabled(cfg.enabled);
        setVpa(cfg.vpa ?? "");
        setQrImageDataUrl(cfg.qrImageDataUrl ?? "");
        setPayeeName(cfg.payeeName);
        setInstructions(cfg.instructions ?? "");
      } else {
        setHasSavedConfig(false);
      }
      setClaims(rows);
    } catch (error) {
      const code = (error as { code?: string })?.code ?? "";
      if (code === "permission-denied") {
        setDenied(true);
      } else {
        setClaimsError("Could not load Direct UPI payment claims from Firestore.");
      }
    } finally {
      setLoadingClaims(false);
    }
  }, [authReady, user]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleQrFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setConfigError(null);
    setUploadingQr(true);
    try {
      const compressed = await compressQrImageToDataUrl(file);
      setQrImageDataUrl(compressed);
      toast.success("QR image ready", "Click Save UPI settings to publish it to /pricing.");
    } catch (error) {
      setConfigError(error instanceof Error ? error.message : "Could not load QR image.");
    } finally {
      setUploadingQr(false);
    }
  };

  const handleSaveConfig = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setConfigError(null);
    const trimmedVpa = vpa.trim();
    if (trimmedVpa && !isValidUpiVpa(trimmedVpa)) {
      setConfigError("Enter a valid UPI ID (for example: yourname@okicici or 9876543210@ybl).");
      return;
    }
    if (!trimmedVpa && !qrImageDataUrl) {
      setConfigError("Add your UPI ID, upload a QR code image, or provide both.");
      return;
    }
    setSavingConfig(true);
    try {
      const saved = await saveDirectUpiConfig(user, {
        enabled,
        vpa: trimmedVpa || undefined,
        qrImageDataUrl: qrImageDataUrl || undefined,
        payeeName,
        instructions: instructions.trim() || undefined,
      });
      setHasSavedConfig(true);
      setVpa(saved.vpa ?? "");
      setQrImageDataUrl(saved.qrImageDataUrl ?? "");
      setPayeeName(saved.payeeName);
      setInstructions(saved.instructions ?? "");
      toast.success(
        "Direct UPI settings saved",
        saved.enabled
          ? saved.vpa && saved.qrImageDataUrl
            ? `Checkout now shows your custom QR and UPI ID (${saved.vpa}).`
            : saved.qrImageDataUrl
              ? "Checkout now shows your uploaded QR code."
              : `Checkout now accepts payments to ${saved.vpa}.`
          : "Direct UPI checkout is paused.",
      );
    } catch (error) {
      setConfigError(
        error instanceof Error ? error.message : "Could not save Direct UPI settings.",
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApprove = async (payment: UpiPaymentRecord) => {
    if (!user) return;
    setActingId(payment.id);
    try {
      const note = adminNotes[payment.id]?.trim();
      await approveUpiPaymentAdmin(user, payment, note);
      setClaims((prev) =>
        prev.map((row) =>
          row.id === payment.id
            ? {
                ...row,
                status: "approved",
                adminNote: note || row.adminNote,
                reviewedBy: user.uid,
                reviewedAt: new Date().toISOString(),
              }
            : row,
        ),
      );
      toast.success(
        "Payment approved",
        `${formatUpiItemLabel(payment)} unlocked for ${payment.payerEmail}.`,
      );
    } catch (error) {
      toast.error(
        "Could not approve payment",
        error instanceof Error ? error.message : "Check Firestore permissions and retry.",
      );
    } finally {
      setActingId(null);
    }
  };

  const handleReject = async (payment: UpiPaymentRecord) => {
    if (!user) return;
    setActingId(payment.id);
    try {
      const note = adminNotes[payment.id]?.trim();
      await rejectUpiPaymentAdmin(user, payment, note);
      setClaims((prev) =>
        prev.map((row) =>
          row.id === payment.id
            ? {
                ...row,
                status: "rejected",
                adminNote: note || row.adminNote,
                reviewedBy: user.uid,
                reviewedAt: new Date().toISOString(),
              }
            : row,
        ),
      );
      toast.info("Payment rejected", `UTR ${payment.utr} was marked rejected.`);
    } catch (error) {
      toast.error(
        "Could not reject payment",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setActingId(null);
    }
  };

  const copyUtr = async (utr: string) => {
    try {
      await navigator.clipboard.writeText(utr);
      setCopiedUtr(utr);
      window.setTimeout(() => setCopiedUtr(null), 1500);
    } catch {
      toast.info("UTR", utr);
    }
  };

  const pendingCount = claims.filter((c) => c.status === "pending").length;
  const visibleClaims = filter === "all" ? claims : claims.filter((c) => c.status === filter);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
            <QrCode className="size-4 text-brand-500" aria-hidden="true" />
            Direct UPI (no Razorpay / zero gateway fees)
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Accept INR payments straight to your own UPI ID with an automatic QR code and verify
            12-digit UTR references right here.
          </p>
        </div>
        {user ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={loadingClaims}
            onClick={() => void loadAll()}
          >
            <RefreshCw className={cn("size-3.5", loadingClaims && "animate-spin")} aria-hidden="true" />
            Refresh UPI
          </Button>
        ) : null}
      </div>

      {!user ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-[var(--text-muted)]">
            Sign in with your verified Firebase admin Google account to configure your UPI ID and
            approve incoming UPI transfers.
          </p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={signingIn}
            onClick={() => void signIn()}
            className="shrink-0"
          >
            <LogIn className="size-3.5" aria-hidden="true" />
            Sign in with Google
          </Button>
        </div>
      ) : denied ? (
        <Callout tone="warning" title="Signed-in Google account is not a Firestore admin">
          This account ({user.email ?? user.uid}) cannot edit Direct UPI settings or approve
          payments. Sign in with the configured admin Google account.
        </Callout>
      ) : (
        <div className="space-y-5">
          <form
            onSubmit={(e) => void handleSaveConfig(e)}
            className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                  Receiver UPI settings
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {hasSavedConfig
                    ? enabled
                      ? "Active on /pricing whenever INR is selected."
                      : "Saved, currently paused."
                    : "Enter your own UPI ID below and save to enable Direct UPI on /pricing."}
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-ink)]">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="size-4 accent-brand-500"
                />
                Enable Direct UPI
              </label>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="admin-upi-vpa"
                  className="block text-xs font-medium text-[var(--text-ink)]"
                >
                  Your UPI ID (optional if QR uploaded)
                </label>
                <input
                  id="admin-upi-vpa"
                  type="text"
                  value={vpa}
                  onChange={(e) => setVpa(e.target.value)}
                  placeholder="yourname@okicici or 9876543210@ybl"
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 font-mono text-xs text-[var(--text-ink)] placeholder:text-[var(--text-muted)]/60 focus:border-brand-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="admin-upi-name"
                  className="block text-xs font-medium text-[var(--text-ink)]"
                >
                  Payee display name
                </label>
                <input
                  id="admin-upi-name"
                  type="text"
                  required
                  maxLength={UPI_PAYEE_NAME_MAX}
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="Balu Tools"
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-muted)]/60 focus:border-brand-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-dashed border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                {qrImageDataUrl ? (
                  <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-1.5 shadow-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrImageDataUrl}
                      alt="Uploaded admin UPI QR code preview"
                      className="size-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex size-24 shrink-0 items-center justify-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)]">
                    <QrCode className="size-8 opacity-60" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-ink)]">
                      Custom QR code image (optional if UPI ID set)
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Upload your own Google Pay, PhonePe, Paytm, BharatPe, or bank QR screenshot
                      (PNG, JPG, or WebP). Automatically resized under 250 KB.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleQrFileChange(e)}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={uploadingQr}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="size-3.5" aria-hidden="true" />
                      {qrImageDataUrl ? "Replace QR image" : "Upload QR image"}
                    </Button>
                    {qrImageDataUrl ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setQrImageDataUrl("")}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-3">
              <label
                htmlFor="admin-upi-instructions"
                className="block text-xs font-medium text-[var(--text-ink)]"
              >
                Checkout instructions (optional)
              </label>
              <input
                id="admin-upi-instructions"
                type="text"
                maxLength={UPI_INSTRUCTIONS_MAX}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Scan using GPay, PhonePe, Paytm, or BHIM and submit the 12-digit UTR."
                className="mt-1 h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-muted)]/60 focus:border-brand-500 focus:outline-none"
              />
            </div>

            {configError ? (
              <p className="mt-3 text-xs text-amber-500">{configError}</p>
            ) : null}

            <div className="mt-4 flex justify-end">
              <Button type="submit" variant="primary" size="sm" loading={savingConfig}>
                Save UPI settings
              </Button>
            </div>
          </form>

          {claimsError ? (
            <Callout tone="warning" title="Could not load UPI claims">
              {claimsError}
            </Callout>
          ) : null}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                Verification queue{" "}
                {pendingCount > 0 ? (
                  <span className="ml-1 font-mono text-xs text-amber-500">
                    ({pendingCount} pending)
                  </span>
                ) : null}
              </h3>
              <Segmented
                label="Filter UPI status"
                value={filter}
                onChange={(v) => setFilter(v as StatusFilter)}
                options={[
                  { value: "pending", label: "Pending" },
                  { value: "all", label: "All" },
                  { value: "approved", label: "Approved" },
                  { value: "rejected", label: "Rejected" },
                ]}
              />
            </div>

            <div className="overflow-x-auto rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
              <table className="w-full min-w-[780px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--surface-line)] text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    <th scope="col" className="px-4 py-2.5 font-semibold">Date</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Item</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Payer</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">UTR</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">Amount</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingClaims && claims.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-muted)]">
                        Loading UPI payment claims…
                      </td>
                    </tr>
                  ) : visibleClaims.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-muted)]">
                        No {filter === "all" ? "" : `${filter} `}UPI payment claims yet.
                      </td>
                    </tr>
                  ) : (
                    visibleClaims.map((row) => {
                      const busy = actingId === row.id;
                      return (
                        <tr
                          key={row.id}
                          className="border-b border-[var(--surface-line)] align-top last:border-0"
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                            {formatDateTime(new Date(row.createdAt).getTime())}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-ink)]">
                            <p className="font-medium">{formatUpiItemLabel(row)}</p>
                            {row.payerNote ? (
                              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                                Note: {row.payerNote}
                              </p>
                            ) : null}
                          </td>
                          <td className="max-w-[200px] truncate px-4 py-3 text-xs text-[var(--text-muted)]">
                            {row.payerEmail}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <button
                              type="button"
                              onClick={() => void copyUtr(row.utr)}
                              className="inline-flex items-center gap-1 font-mono text-xs text-[var(--text-ink)] hover:text-brand-500"
                            >
                              {row.utr}
                              {copiedUtr === row.utr ? (
                                <Check className="size-3 text-emerald-500" aria-hidden="true" />
                              ) : (
                                <Copy className="size-3 text-[var(--text-muted)]" aria-hidden="true" />
                              )}
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[var(--text-ink)]">
                            {formatMoney(row.amountMinor, "INR")}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={cn(
                                "inline-flex rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.04em]",
                                row.status === "approved"
                                  ? "bg-emerald-500/15 text-emerald-500"
                                  : row.status === "rejected"
                                    ? "bg-red-500/15 text-red-500"
                                    : "bg-amber-500/15 text-amber-500",
                              )}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            {row.status === "pending" ? (
                              <div className="flex flex-col items-end gap-1.5">
                                <input
                                  type="text"
                                  maxLength={160}
                                  value={adminNotes[row.id] ?? ""}
                                  onChange={(e) =>
                                    setAdminNotes((prev) => ({ ...prev, [row.id]: e.target.value }))
                                  }
                                  placeholder="Optional note"
                                  className="h-7 w-36 rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-2 text-[11px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)]/60 focus:border-brand-500 focus:outline-none"
                                />
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleApprove(row)}
                                    className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60"
                                  >
                                    <CheckCircle2 className="size-3" aria-hidden="true" />
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleReject(row)}
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-red-500/40 px-2.5 text-[11px] font-semibold text-red-500 transition-colors hover:bg-red-500/10 disabled:opacity-60"
                                  >
                                    <XCircle className="size-3" aria-hidden="true" />
                                    Reject
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[var(--text-muted)]">
                                {row.adminNote ?? "Reviewed"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
