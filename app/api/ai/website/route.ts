import { z } from "zod";
import { AiError, isAiConfigured, resolveProvider } from "@/lib/ai/provider";
import { isGeminiConfigured, runGeminiText } from "@/lib/ai/gemini-stream";
import { sanitizeWebsiteProject } from "@/lib/tools/engines/website-builder";
import { clientIp } from "@/lib/api/respond";
import { verifyRequestUser } from "@/lib/billing/auth";
import { consumeOneAiCredit, getUserBillingSnapshot } from "@/lib/billing/stripe-provider";
import { evaluateAiQuota, recordAiUsage } from "@/lib/billing/usage";
import { NO_STORE, guardRateLimit, handleAiFailure, readJsonBody } from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const websiteRequestSchema = z.object({
  prompt: z.string().trim().min(4, "Describe the website you want to build.").max(1200),
  brandName: z.string().trim().max(80).optional(),
  style: z.enum(["auto", "light", "dark", "editorial", "warm"]).optional().default("auto"),
});

const SYSTEM_PROMPT = `You are a senior web designer and conversion copywriter.
Return ONLY valid JSON (no markdown code fences, no commentary) matching this exact schema:
{
  "meta": {
    "brand": "string",
    "title": "string (50-60 chars SEO title)",
    "description": "string (120-155 chars meta description)"
  },
  "theme": {
    "mode": "light" | "dark",
    "accent": "#rrggbb (tasteful high-contrast hex accent matching the industry)",
    "font": "sans" | "serif" | "geometric",
    "radius": "sharp" | "rounded" | "soft"
  },
  "sections": [
    { "type": "navbar", "data": { "brand": "string", "links": [{"label":"string","href":"#features"}], "ctaLabel": "string", "ctaHref": "#contact", "sticky": true } },
    { "type": "hero", "data": { "kicker": "string", "headline": "string (punchy, under 12 words)", "subheadline": "string (1-2 crisp sentences)", "primaryLabel": "string", "primaryHref": "#contact", "secondaryLabel": "string", "secondaryHref": "#features", "align": "left" | "center" } },
    { "type": "stats", "data": { "heading": "string", "items": [{"value":"string","label":"string"}] } },
    { "type": "features", "data": { "heading": "string", "subheading": "string", "columns": 2 | 3, "items": [{"title":"string","description":"string"}] } },
    { "type": "pricing", "data": { "heading": "string", "subheading": "string", "tiers": [{"name":"string","price":"string","period":"/month","description":"string","features":"line1\\nline2\\nline3","ctaLabel":"string","ctaHref":"#contact","highlighted":boolean}] } },
    { "type": "testimonials", "data": { "heading": "string", "items": [{"quote":"string","author":"string","role":"string"}] } },
    { "type": "faq", "data": { "heading": "string", "subheading": "string", "items": [{"question":"string","answer":"string"}] } },
    { "type": "cta", "data": { "heading": "string", "subheading": "string", "primaryLabel": "string", "primaryHref": "#contact", "secondaryLabel": "", "secondaryHref": "" } },
    { "type": "contact", "data": { "heading": "string", "subheading": "string", "email": "hello@domain.example", "buttonLabel": "string" } },
    { "type": "footer", "data": { "brand": "string", "tagline": "string", "links": [{"label":"string","href":"#features"}], "copyright": "© 2026 Brand. All rights reserved." } }
  ]
}
Rules:
- Always start with "navbar" and "hero", and end with "footer".
- Pick 6 to 9 sections that genuinely fit the requested website (for example: omit pricing for a personal portfolio unless requested; include pricing/services for businesses/SaaS).
- Write realistic, natural, domain-specific copy — no lorem ipsum or generic filler.
- Keep navbar links matching section anchors (#features, #stats, #pricing, #testimonials, #faq, #contact).
- Output pure JSON only.`;

function extractJsonObject(text: string): unknown {
  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const start = stripped.indexOf("{");
    const end = stripped.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(stripped.slice(start, end + 1));
    }
    throw new Error("Model did not return valid JSON.");
  }
}

function styleInstruction(style: "auto" | "light" | "dark" | "editorial" | "warm"): string {
  switch (style) {
    case "light":
      return "Use light mode with a clean modern sans font and crisp accent colour.";
    case "dark":
      return "Use dark mode with a geometric font and vibrant high-contrast accent colour.";
    case "editorial":
      return "Use light mode, serif heading font, sharp corners, and understated ink/charcoal accent.";
    case "warm":
      return "Use warm amber/terracotta/emerald tones with soft rounded corners.";
    default:
      return "Choose the mode, font pairing, corner radius, and accent colour that best fit the brand and industry.";
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "chat");
    if (limited) return limited;

    const body = await readJsonBody(request, websiteRequestSchema);

    const user = await verifyRequestUser(request);
    const usageKey = user ? `uid:${user.uid}` : `ip:${clientIp(request)}`;
    const billing = await getUserBillingSnapshot(user, usageKey);
    const quota = evaluateAiQuota(usageKey, billing.plan, billing.creditBalance);
    if (!quota.allowed) {
      return Response.json(
        {
          ok: false as const,
          error: {
            code: "quota_exceeded" as const,
            message:
              "You have reached this month's free AI website generation limit. Upgrade to Pro or add non-expiring AI credits to keep generating.",
            used: quota.usage.aiUsedThisMonth,
            limit: quota.usage.aiLimit,
            creditBalance: billing.creditBalance,
          },
        },
        { status: 402, headers: NO_STORE },
      );
    }

    const hasGemini = isGeminiConfigured();
    const hasCustomProvider = isAiConfigured();
    if (!hasGemini && !hasCustomProvider) {
      throw new AiError("not_configured", { detail: "no provider is configured" });
    }

    const userPrompt = [
      `Build a complete website for this brief:\n${body.prompt}`,
      body.brandName ? `Brand name: ${body.brandName}` : "",
      `Visual style direction: ${styleInstruction(body.style)}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    let rawText = "";
    let modelName = "";

    if (hasGemini) {
      const result = await runGeminiText({
        systemInstruction: SYSTEM_PROMPT,
        prompt: userPrompt,
      });
      rawText = result.text;
      modelName = result.model;
    } else {
      const provider = resolveProvider();
      const result = await provider.chat({
        system: SYSTEM_PROMPT,
        prompt: userPrompt,
        temperature: 0.6,
      });
      rawText = result.text;
      modelName = result.model;
    }

    const parsed = extractJsonObject(rawText);
    const project = sanitizeWebsiteProject(parsed);
    if (!project) {
      throw new AiError("upstream", {
        detail: "Generated output could not be converted into a valid website layout.",
      });
    }

    if (quota.usedCredit && user) {
      await consumeOneAiCredit(user).catch((err) => {
        console.warn("[billing] failed to decrement AI credit:", (err as Error).message);
      });
    } else {
      recordAiUsage(usageKey);
    }

    return Response.json(
      { ok: true as const, project, model: modelName },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    return handleAiFailure(error, "chat");
  }
}
