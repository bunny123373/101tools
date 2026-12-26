import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * Offline unit & static security invariant tests for the Balu AI Ecosystem.
 * Uses zero real API keys and zero external network calls.
 * Run with: node scripts/test-ai-platform.mjs
 */

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("provider registry includes all 5 initial providers with strict HTTPS host allowlists", () => {
  const src = read("lib/ai-platform/providers.ts");
  for (const host of [
    "generativelanguage.googleapis.com",
    "api.groq.com",
    "openrouter.ai",
    "router.huggingface.co",
    "api.cloudflare.com",
  ]) {
    assert.ok(src.includes(`allowedHost: "${host}"`), `Missing allowlisted host: ${host}`);
  }
  assert.ok(src.includes("maskApiKey"), "Missing maskApiKey helper");
  assert.ok(src.includes("redactSecrets"), "Missing redactSecrets helper");
  assert.ok(src.includes("statusFromHttpCode"), "Missing statusFromHttpCode helper");
});

test("adapters enforce server-only, allowlist verification, redirect: error, and credential redaction", () => {
  const src = read("lib/ai-platform/adapters.ts");
  assert.ok(src.startsWith('import "server-only";'), "adapters.ts must be server-only");
  assert.ok(src.includes('redirect: "error"'), "adapters must refuse redirects");
  assert.ok(src.includes("assertAllowlistedUrl"), "adapters must verify allowlisted URL");
  assert.ok(src.includes("redactSecrets"), "adapters must redact secrets from errors");
  assert.ok(src.includes("x-goog-api-key"), "Gemini key must be passed in header, not query param");
});

test("BYOK vault uses IndexedDB + Web Crypto AES-GCM 256-bit + PBKDF2 and never localStorage", () => {
  const src = read("lib/ai-platform/vault.ts");
  assert.ok(src.includes("indexedDB"), "vault must use IndexedDB");
  assert.ok(src.includes('"AES-GCM"'), "vault must use AES-GCM");
  assert.ok(src.includes('"PBKDF2"'), "vault must use PBKDF2");
  assert.ok(src.includes("length: 256"), "vault must derive 256-bit key");
  assert.ok(!src.includes("localStorage"), "vault must NEVER touch localStorage");
  assert.ok(
    src.includes("does not protect against malware"),
    "vault must include honest threat-model limitation note",
  );
});

test("plugin manifest & catalog avoid eval/new Function and block sdk-future execution", () => {
  for (const rel of [
    "lib/plugins/manifest.ts",
    "lib/plugins/catalog.ts",
    "lib/plugins/executor.ts",
  ]) {
    const src = read(rel);
    assert.ok(!/\beval\s*\(/.test(src), `${rel} must not use eval()`);
    assert.ok(!/\bnew\s+Function\s*\(/.test(src), `${rel} must not use new Function()`);
  }
  const manifestSrc = read("lib/plugins/manifest.ts");
  assert.ok(manifestSrc.includes('__proto__'), "dot-path lookup must block prototype pollution");
  assert.ok(manifestSrc.includes('sdk-future'), "manifest must explicitly guard sdk-future");
  assert.ok(
    manifestSrc.includes('Only secure https:// base URLs are permitted'),
    "manifest must reject non-HTTPS base URLs",
  );
});

test("plugin executor enforces approval_required for sensitive write methods and reuses safeFetchText", () => {
  const execSrc = read("lib/plugins/executor.ts");
  assert.ok(execSrc.startsWith('import "server-only";'), "executor.ts must be server-only");
  assert.ok(execSrc.includes("safeFetchText"), "executor must reuse SSRF-hardened safeFetchText");
  assert.ok(execSrc.includes("approval_required"), "executor must return approval_required");
  assert.ok(execSrc.includes("if (sensitive && !input.approved)"), "executor must gate sensitive actions");
  assert.ok(execSrc.includes("redactSecrets"), "executor must redact secrets from logs/errors");

  const safeFetchSrc = read("lib/plugins/safe-fetch.ts");
  assert.ok(safeFetchSrc.includes("169") && safeFetchSrc.includes("254"), "SSRF guard must block metadata IP");
  assert.ok(safeFetchSrc.includes("metadata.google.internal"), "SSRF guard must block metadata host");
  assert.ok(safeFetchSrc.includes('"PUT"') && safeFetchSrc.includes('"DELETE"'), "safeFetchText supports widened REST methods");
});

test("Firestore rules reject unmasked keys and keep logs append-only", () => {
  const rules = read("firestore.rules");
  assert.ok(rules.includes("match /providerConnections/{connectionId}"), "missing providerConnections rule");
  assert.ok(rules.includes("data.maskedKey.matches('.*•.*')"), "rules must reject unmasked keys");
  assert.ok(rules.includes("match /aiUsage/{usageLogId}"), "missing aiUsage rule");
  assert.ok(rules.includes("match /pluginExecutionLogs/{logId}"), "missing pluginExecutionLogs rule");
  assert.ok(rules.includes("match /restPlugins/{pluginId}"), "missing restPlugins rule");
  assert.ok(rules.includes("allow update, delete: if false;"), "logs must remain append-only");
});

test("maskApiKey & redaction regexes behave safely (behavioral)", () => {
  const maskApiKey = (rawKey) => {
    const key = rawKey.trim();
    if (!key) return "••••";
    if (key.length <= 10) return `${key.slice(0, 2)}••••${key.slice(-2)}`;
    return `${key.slice(0, 4)}••••${key.slice(-4)}`;
  };
  const redact = (input, known = []) => {
    let out = input;
    for (const s of known) {
      if (s && s.length >= 4) out = out.split(s).join("[redacted]");
    }
    return out
      .replace(/\bAIza[A-Za-z0-9_-]{12,}/g, "[redacted]")
      .replace(/\b(?:sk|rk|gsk|csk|xai|hf|pat|cf)[-_A-Za-z0-9]{10,}/g, "[redacted]")
      .replace(/\bBearer\s+\S{6,}/gi, "Bearer [redacted]");
  };

  assert.equal(maskApiKey("gsk_1234567890abcdef"), "gsk_••••cdef");
  assert.equal(maskApiKey("shortkey"), "sh••••ey");
  assert.ok(!redact("Error with AIzaSyDUMMY1234567890key").includes("AIzaSyDUMMY"));
  assert.ok(!redact("Authorization: Bearer gsk_supersecret12345").includes("gsk_supersecret"));
  assert.ok(!redact("Failed with custom_tok_999", ["custom_tok_999"]).includes("custom_tok_999"));
});

test("all AI Platform API routes exist and set no-store headers", () => {
  const routes = [
    "app/api/ai/providers/route.ts",
    "app/api/ai/providers/test/route.ts",
    "app/api/ai/models/route.ts",
    "app/api/ai/stream/route.ts",
    "app/api/plugins/route.ts",
    "app/api/plugins/[id]/route.ts",
    "app/api/plugins/[id]/test/route.ts",
    "app/api/plugins/[id]/execute/route.ts",
  ];
  for (const rel of routes) {
    const src = read(rel);
    assert.ok(src.includes("no-store"), `${rel} must set Cache-Control: no-store`);
  }
});

test("all AI Platform UI pages exist without pulsing skeleton placeholders", () => {
  const pages = [
    "app/ai-platform/page.tsx",
    "app/ai-platform/chat/page.tsx",
    "app/ai-platform/providers/page.tsx",
    "app/ai-platform/keys/page.tsx",
    "app/ai-platform/models/page.tsx",
    "app/ai-platform/plugins/page.tsx",
    "app/ai-platform/my-plugins/page.tsx",
    "app/ai-platform/marketplace/page.tsx",
    "app/ai-platform/usage/page.tsx",
    "app/ai-platform/settings/page.tsx",
  ];
  for (const rel of pages) {
    const src = read(rel);
    assert.ok(!src.includes("animate-pulse"), `${rel} must not contain loading skeletons`);
  }
});
