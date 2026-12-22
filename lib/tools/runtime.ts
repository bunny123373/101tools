import "server-only";

import type { Tool, ToolStatus } from "./types";
import { isGeminiConfigured } from "@/lib/ai/gemini-stream";

/**
 * Resolves a tool's *effective* status at request time.
 *
 * The registry stores the pessimistic, default-deployment truth: a tool whose
 * provider is not configured is marked `setup-required`. Once `GEMINI_API_KEY`
 * or an explicit custom provider key is configured, the badge flips to
 * `stable` ("Live") automatically.
 */
export function resolveToolStatus(tool: Tool): ToolStatus {
  if (tool.status !== "setup-required") return tool.status;

  const hasGemini = isGeminiConfigured();

  // AI-backed tools: configured when Gemini or a custom OpenAI-compatible key exists.
  if (tool.processing === "ai") {
    return hasGemini || Boolean(process.env.AI_API_KEY) ? "stable" : "setup-required";
  }

  if (tool.id === "audio-to-text") {
    return hasGemini || Boolean(process.env.TRANSCRIPTION_API_KEY)
      ? "stable"
      : "setup-required";
  }

  // Server-backed tools that depend on a named integration.
  const requirements: Record<string, string> = {
    "pdf-protect": "PDF_ENCRYPTION_API_KEY",
    "pdf-remove-password": "PDF_ENCRYPTION_API_KEY",
  };
  const variable = requirements[tool.id];
  if (variable && process.env[variable]) return "stable";

  return "setup-required";
}

/** Builds a serialisable toolId → resolved ToolStatus map for Server Components. */
export function getResolvedStatusMap(
  tools: readonly Tool[],
): Record<string, ToolStatus> {
  const map: Record<string, ToolStatus> = {};
  for (const tool of tools) {
    const resolved = resolveToolStatus(tool);
    if (resolved !== tool.status) {
      map[tool.id] = resolved;
    }
  }
  return map;
}

/**
 * Environment variables an operator must set, for display in the admin panel
 * and the API docs page. Returns presence only — never a value.
 */
export interface EnvRequirement {
  name: string;
  required: boolean;
  purpose: string;
  configured: boolean;
}

export function getEnvRequirements(): readonly EnvRequirement[] {
  const requirements: Omit<EnvRequirement, "configured">[] = [
    { name: "NEXT_PUBLIC_SITE_URL", required: false, purpose: "Canonical origin for metadata, sitemap and share links" },
    { name: "GEMINI_API_KEY", required: false, purpose: "Enables all AI Chat, Vision, Image, PDF Chat, and Audio Transcription tools" },
    { name: "AI_PROVIDER", required: false, purpose: "Optional fallback AI provider name (defaults to openai-compatible)" },
    { name: "AI_API_KEY", required: false, purpose: "Optional fallback OpenAI-compatible AI key" },
    { name: "AI_BASE_URL", required: false, purpose: "OpenAI-compatible endpoint (OpenAI, Groq, OpenRouter, Ollama…)" },
    { name: "AI_MODEL", required: false, purpose: "Chat model id used by fallback provider" },
    { name: "AI_IMAGE_MODEL", required: false, purpose: "Image model id used by fallback provider" },
    { name: "AI_TIMEOUT_MS", required: false, purpose: "Upstream request timeout (default 60000)" },
    { name: "PDF_ENCRYPTION_API_KEY", required: false, purpose: "Enables PDF password protect / remove" },
    { name: "TRANSCRIPTION_API_KEY", required: false, purpose: "Optional override transcription provider key" },
    { name: "DATABASE_URL", required: false, purpose: "Persists favourites, history, usage and tool requests for signed-in users" },
    { name: "ADMIN_PASSWORD", required: false, purpose: "Password that unlocks /admin login" },
    { name: "AUTH_SECRET", required: false, purpose: "Session signing secret for authentication" },
    { name: "ADMIN_SECRET", required: false, purpose: "Unlocks /admin when no auth provider is configured" },
    { name: "STRIPE_SECRET_KEY", required: false, purpose: "Enables one-time contributions on /support" },
    { name: "STRIPE_WEBHOOK_SECRET", required: false, purpose: "Verifies Stripe donation webhooks" },
    { name: "RAZORPAY_KEY_ID", required: false, purpose: "Enables Razorpay UPI, Card, and Netbanking checkout on /pricing (rzp_test_ / rzp_live_)" },
    { name: "RAZORPAY_KEY_SECRET", required: false, purpose: "Server-only secret for Razorpay Orders API and payment signature verification" },
    { name: "RAZORPAY_WEBHOOK_SECRET", required: false, purpose: "Verifies POST /api/billing/razorpay/webhook signatures" },
    { name: "UPI_VPA", required: false, purpose: "Optional fallback UPI ID for zero-gateway direct UPI QR payments (also editable in /admin/revenue)" },
    { name: "UPI_PAYEE_NAME", required: false, purpose: "Optional fallback display name for direct UPI QR payments" },
    { name: "RESEND_API_KEY", required: false, purpose: "Sends contact notifications and API credit threshold alert emails" },
    { name: "MAIL_FROM", required: false, purpose: "Verified Resend sender address for outgoing alert emails" },
    { name: "MAIL_TO", required: false, purpose: "Default operator recipient for email alerts" },
    { name: "CRON_SECRET", required: false, purpose: "Authenticates automated scheduled calls to POST /api/admin/alerts/cron (min 16 chars)" },
    { name: "ALERT_RECIPIENT_EMAIL", required: false, purpose: "Optional override recipient email for scheduled credit threshold checks" },
    { name: "NEXT_PUBLIC_ANALYTICS_ENDPOINT", required: false, purpose: "Receives anonymous aggregated usage counters (off by default)" },
    { name: "CONTACT_FORM_ENDPOINT", required: false, purpose: "Where /contact submissions are delivered" },
    { name: "NEXT_PUBLIC_CROSS_ORIGIN_ISOLATED", required: false, purpose: "Sets COOP/COEP headers, required only for ffmpeg.wasm" },
  ];

  return requirements.map((requirement) => ({
    ...requirement,
    configured: Boolean(process.env[requirement.name]),
  }));
}
