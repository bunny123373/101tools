# Balu Tools AI Platform & Plugin Ecosystem

## Architecture Overview
```
User Interface (/ai-platform/*)
  ↓
AiPlatformProvider (in-memory keys + optional encrypted IndexedDB vault + Firestore non-secret metadata)
  ↓
API Routes (/api/ai/providers, /api/ai/providers/test, /api/ai/models, /api/ai/stream, /api/plugins/*)
  ↓
Provider Adapters (allowlisted HTTPS only) & Plugin Execution Engine (safeFetchText SSRF guard)
  ↓
Normalized Results, Streaming SSE Events & Approval-Gated Tool Calls
```

## Supported AI Providers
1. **Google Gemini** (`generativelanguage.googleapis.com`, key passed via `x-goog-api-key` header)
2. **Groq** (`api.groq.com/openai/v1`)
3. **OpenRouter** (`openrouter.ai/api/v1`)
4. **Hugging Face** (`router.huggingface.co/v1`)
5. **Cloudflare Workers AI** (`api.cloudflare.com/client/v4`, requires Account ID)

## BYOK Security Model
- **Default**: Keys stay strictly in React memory for the current session. Never written to `localStorage`, Firestore, or `NEXT_PUBLIC_*`.
- **Optional Device Storage**: IndexedDB (`balu_ai_key_vault_v1`) encrypted via Web Crypto API (`AES-GCM` 256-bit, random 12-byte IV, `PBKDF2-SHA256` 150,000 iterations, random 16-byte salt).
- **Honest Limitation**: Browser-side encryption reduces casual exposure on disk, but cannot protect against malware, malicious browser extensions, or active XSS in a compromised browser session.
- **Server Routes**: Credentials are passed per request over HTTPS, never stored or logged, and redacted from all error responses.

## Custom Plugin System
- **Type A — REST API Plugin**: Validated JSON manifest (`baseUrl` HTTPS-only, relative `endpoint`, `GET`/`POST`/`PUT`/`PATCH`/`DELETE`, auth config, input schema, safe dot-path `responseMapping`).
- **Type B — Built-in Plugin**: Browser-native utilities (Calculator without `eval()`, JSON Formatter, URL Parser, UUID Generator, Base64, URL Codec, JSON↔CSV, Date Converter, Regex Tester, Robots.txt Generator).
- **Type C — SDK Plugin (Roadmap)**: Architectural preview only. Arbitrary uploaded JavaScript/TypeScript execution is disabled.

### Safeguards
- SSRF guard (`lib/plugins/safe-fetch.ts`) blocks private IPv4/IPv6 ranges, localhost, `.internal`, and cloud metadata hosts, checks DNS resolution, validates redirects manually, and enforces response byte/time limits.
- Sensitive actions (`POST`, `PUT`, `PATCH`, `DELETE`, or `sensitive: true`) require explicit user approval (`approved: true`) before execution.

## Firestore Collections (Owner-Scoped, Non-Secret Only)
- `/users/{userId}/providerConnections/{connectionId}` — masked keys only (enforced by rules)
- `/users/{userId}/aiUsage/{usageLogId}` — append-only provider-reported token counts & latency
- `/users/{userId}/pluginExecutionLogs/{logId}` — append-only duration, status, and sanitized errors
- `/users/{userId}/restPlugins/{pluginId}` — non-secret custom REST plugin manifests

## Verification
Run:
```bash
npm run typecheck
node scripts/test-ai-platform.mjs
```
