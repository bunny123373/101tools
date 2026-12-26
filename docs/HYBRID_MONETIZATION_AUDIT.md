# Hybrid Monetization — Repository Audit

Audit date: 2026-12-26
Repository: `bunny123373/101tools`
Audited ref: `main`
Working branch: `feature/hybrid-monetization-audit`

## Safety decision

No production code has been changed in this audit commit. The default `main` branch remains untouched. This report records verified code findings and the safe order for implementation. Do not enable live payments until the issues below are resolved and tested.

## Verified foundations

- Next.js 16.3.8, React 19.3, TypeScript 5.9, Firebase client/auth/Firestore, MongoDB and Stripe are already dependencies.
- Firebase Google sign-in exists (`lib/firebase/client.ts`); server routes verify Firebase ID tokens (`lib/billing/auth.ts`).
- A plan/catalog exists (`lib/billing/plans.ts`, `lib/billing/catalog.ts`).
- Pricing UI and checkout routes already exist (`app/pricing/page.tsx`, `components/billing/PricingView.tsx`).
- Stripe subscription and credit checkout code exists (`lib/billing/stripe-provider.ts`, `app/api/billing/checkout/route.ts`, `app/api/billing/credits/route.ts`, `app/api/billing/webhook/route.ts`).
- Razorpay order, payment verification and webhook routes exist (`lib/billing/razorpay-provider.ts`, `app/api/billing/razorpay/order/route.ts`, `app/api/billing/razorpay/verify/route.ts`, `app/api/billing/razorpay/webhook/route.ts`).
- Usage quotas and Firestore usage persistence exist (`lib/billing/usage.ts`, `lib/billing/firestore-usage.ts`).
- Rewarded-ad and referral credit modules exist.
- Payment gateways default to paused in `.env.example` and `lib/billing/provider.ts`.

## Gaps / risks found

### P0 — Pricing catalog must be corrected before selling

In `lib/billing/catalog.ts`, all INR plan and credit-pack prices currently resolve to 100 paise (₹1). This is a serious pricing configuration issue. Do not enable live checkout until the owner sets intended INR prices and tests the displayed amount against the server-created gateway order.

### P0 — Razorpay entitlement and processed-payment state are in process memory

`lib/billing/razorpay-provider.ts` stores entitlement records and processed payment IDs in global in-memory Maps/Sets. Serverless restarts, multiple instances and deployments do not share this state. It is not a durable production ledger and cannot guarantee cross-instance idempotency. Move authoritative payment/entitlement/credit records to a durable transactional store before relying on Razorpay production payments.

### P1 — Existing plan model is not the requested plan catalog

Current plan IDs are `free`, `pro`, `business`; there are no separate Starter and Premium tiers in the existing typed model. Avoid renaming plan IDs or changing the public pricing UI without a migration and compatibility plan.

### P1 — BYOK is not verified as implemented

The inspected AI provider module reads platform-level server environment credentials (`AI_API_KEY` / `OPENROUTER_API_KEY`). No user-owned key vault or user-specific provider selection was found in the inspected paths. Implement BYOK as a separate server-only credential service; never put provider keys in Firestore client-readable documents or browser storage.

### P1 — Profit analytics are not yet an authoritative financial ledger

The inspected code has usage tracking and revenue/admin UI, but no verified unified durable ledger was established in this audit. Revenue, provider cost, gateway fees, refunds and credit liabilities must be recorded separately. Do not display estimated margin as audited profit.

### P2 — Documentation is inconsistent

README describes paid plans as not implemented, while newer source files include checkout, credit packs and payment flows. Update README only after behavior is tested and accurately reflects deployed configuration.

## Recommended implementation sequence

1. Fix and test INR catalog amounts; keep payment gateways paused.
2. Inspect and harden Stripe and Razorpay fulfillment paths, especially webhook idempotency and credit persistence.
3. Add durable credit ledger / wallet operations with atomic debit, refund and unique transaction references.
4. Add BYOK server-side encryption and provider adapters, keeping existing platform provider behavior as the fallback.
5. Add per-tool provider cost recording and margin reporting.
6. Connect subscription entitlements to durable verified payment state.
7. Add tests for replayed webhooks, concurrent credit use, provider failure, BYOK isolation and subscription expiry.
8. Only then enable a live payment gateway after test-mode verification.

## Non-negotiable compatibility rules

- Keep all existing tool routes, registry entries and request/response contracts unchanged unless a specific migration requires otherwise.
- Do not edit `main` directly; work on a feature branch and open a reviewable PR.
- Keep payment gateways paused during development.
- Do not store raw BYOK keys in browser state, Firestore client documents, logs or API responses.
- Do not deduct platform credits for BYOK provider calls.
- Do not claim tests or deployment succeeded unless they were actually run and verified.

## Files inspected

`package.json`, `README.md`, `next.config.ts`, `.env.example`, `lib/ai/provider.ts`, `lib/billing/provider.ts`, `lib/billing/plans.ts`, `lib/billing/catalog.ts`, `lib/billing/auth.ts`, `lib/billing/stripe-provider.ts`, `lib/billing/razorpay-provider.ts`, `lib/billing/firestore-usage.ts`, `lib/billing/ad-rewards-server.ts`, `app/pricing/page.tsx`, `components/billing/PricingView.tsx`, billing API routes and `firestore.rules`.
