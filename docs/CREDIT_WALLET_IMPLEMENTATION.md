# Durable Credit Wallet & Append-Only Ledger

This document describes Balu Tools' server-authoritative Credit Wallet, immutable append-only ledger, and idempotent payment order system backed by Firebase Firestore REST transactions.

## Architecture

- **`lib/billing/firebase-admin-auth.ts`** (`server-only`): Validates `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`, checks that the project ID matches `firebase-applet-config.json`, and mints short-lived RS256 Google OAuth2 bearer tokens using native `node:crypto` (zero extra npm dependencies).
- **`lib/billing/wallet-ledger.ts`** (pure TypeScript): Implements `CreditWalletEngine` over `WalletTransactionStore` with strict replay protection, server-derived catalog pricing, idempotent payment & spend keys, compensating refund entries, and metadata sanitization. Also exports `createInMemoryWalletStore()` with optimistic concurrency for automated race testing.
- **`lib/billing/wallet-firestore.ts`** (`server-only`): Concrete Firestore REST v1 transactional adapter (`:beginTransaction`, `GET ?transaction=...`, `:commit` with `currentDocument: { exists: false }` and `REQUEST_TIME`, `:rollback` on read-only/aborted transactions, retry with jitter on contention).

## Firestore Collections

| Path | Writer | Client Access | Purpose |
| :--- | :--- | :--- | :--- |
| `/users/{uid}/wallet/current` | Admin server only | Owner/Admin `get` only | Authoritative paid credit balance (`paidCredits`), lifetime totals, version |
| `/users/{uid}/walletTransactions/{txId}` | Admin server only | Owner/Admin `get`/`list` only | Immutable append-only ledger (`purchase`, `spend`, `refund`, `adjustment`, `plan_activation`) |
| `/billingOrders/{orderId}` | Admin server only | Owner/Admin `get`, Admin `list` | Server-priced orders (`pending` -> `paid`/`failed`/`refunded`) |
| `/billingPayments/{provider}_{paymentId}` | Admin server only | Denied (`false`) | Global uniqueness index preventing cross-order/cross-user replay attacks |
| `/users/{uid}/entitlements/current` | Admin server only | Owner/Admin `get` only | Durable active subscription tier synced from Stripe/Razorpay |

## Balance Composition & Spend Priority

`GET /api/billing/status` returns both the unified `creditBalance` (`totalAvailableCredits`) and pool breakdown:
1. `rewardCredits` — rewarded-ad credits (spent first)
2. `referralCredits` — referral bonus credits (spent second)
3. `paidCredits` — durable Firestore wallet from Stripe/Razorpay packs (spent third via atomic `spendPaidCredits` with `allowPartial: true` and `idempotencyKey`)
4. `upiCredits` — approved Direct UPI credits tracked via monotonic `usage.creditsSpent` (spent last)

## Preserved Profitable Pricing

- **Pro**: `₹699/mo · ₹6,499/yr` | `$9/mo · $84/yr`
- **Business**: `₹2,199/mo · ₹21,499/yr` | `$29/mo · $288/yr`
- **Credit packs**: Starter `₹399 / $5` (100), Creator `₹1,499 / $19` (500), Studio `₹3,999 / $49` (1,500)
- **OpenAI images**: `creditsOnly: true` by default with positive gross margin even at Studio bulk pricing.

## Required Server-Only Environment Variables

Payment processing remains **paused** (`isBillingRuntimePaused() === true`) until `PAYMENT_GATEWAYS_PAUSED=false` **and** all three Firebase service account variables are configured and valid:

```bash
FIREBASE_PROJECT_ID=login-2a06a
FIREBASE_CLIENT_EMAIL=<service-account>@login-2a06a.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
# Optional override (defaults to firebase-applet-config.json firestoreDatabaseId)
# FIREBASE_DATABASE_ID=ai-studio-balutools-600afdf6-cc26-49ee-9192-7f1d9211f14e
```

Never place these in `NEXT_PUBLIC_*` variables or client bundles.

## Provider Compatibility

- **Razorpay**: In-memory `Map`/`Set` stores removed completely. Orders are persisted before checkout; `verifyAndRecordRazorpayPayment` and async webhooks (`payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `payment.refunded`) execute atomically via `CreditWalletEngine`.
- **Stripe**: Customer metadata credit balances (`credit_balance`, `processed_credit_sessions`) removed completely. Checkout sessions persist `billingOrders/{session.id}`; webhooks return HTTP `503` (`retryable: true`) if the wallet is unconfigured so Stripe retries cleanly.
- **Direct UPI**: Remains intact and compatible via `upiPayments` and `usage.creditsSpent`.

## Verification

```bash
npm run test:wallet
npm run typecheck
npm run check:readme
npx eslint firestore.rules lib/billing/*.ts app/api/billing/**/route.ts app/api/ai/lib/http.ts
```
