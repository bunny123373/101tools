# Credit Wallet & Transaction Ledger — Implementation Gate

## Current state (verified on `feature/hybrid-monetization-audit`)

- The billing snapshot adds Razorpay credits from `getRazorpayEntitlement()`.
- `lib/billing/razorpay-provider.ts` currently stores Razorpay entitlements and processed payment IDs in process memory (`Map` / `Set`). This is not durable on Vercel serverless and is not safe for payment idempotency.
- Rewarded-ad and referral credits are separate Firestore documents and are currently added to the displayed balance.
- Stripe credit purchases use Stripe customer metadata for balance/session tracking.
- The current Firestore rules do not expose a unified append-only paid-credit ledger.
- Therefore, the current balance is not yet a durable, provider-independent wallet. Do not enable live payments on this basis.

## Required production design

### Canonical documents

Use Firestore server-side Admin credentials only. Never let the browser create, update, or delete wallet balances or paid-credit ledger rows.

`users/{uid}/wallet/current`
- `ownerId`: Firebase UID
- `paidCredits`: non-negative integer
- `updatedAt`: server timestamp
- `schemaVersion`: integer

`users/{uid}/walletTransactions/{transactionId}` (append-only)
- `ownerId`: Firebase UID
- `type`: `purchase | spend | refund | adjustment | migration`
- `provider`: `razorpay | stripe | admin | system`
- `providerPaymentId`: provider's immutable payment/session identifier, when applicable
- `creditsDelta`: signed integer
- `amountMinor`: integer (0 for non-payment entries)
- `currency`: `INR | USD` or null
- `status`: `posted | reversed`
- `createdAt`: server timestamp
- `metadata`: allowlisted, non-secret fields only

`billingOrders/{providerOrderId}`
- `ownerId`, `provider`, `kind`, `catalogId`, `amountMinor`, `currency`, `status`, `createdAt`
- Store server-derived catalog values; never trust client-supplied amount or credit quantity.

### Atomic payment posting

For every verified captured payment, perform one Firestore transaction:
1. Read `billingOrders/{orderId}`, wallet and deterministic transaction document.
2. Confirm owner, catalog ID, amount, currency and captured state against provider API/webhook data.
3. If transaction already exists, return the previous result without changing balance.
4. Create the immutable transaction document and increment `paidCredits` in the same transaction.
5. Reject duplicate provider payment IDs and mismatched order metadata.
6. For refunds/chargebacks, append a compensating negative transaction; never edit history.

### Spending

- Spend credits on the server only, in the same atomic transaction as the operation reservation.
- Use deterministic idempotency keys per AI job so retries cannot spend twice.
- Reject negative balances; never rely on client-side quota checks.
- BYOK requests should not consume platform-paid credits unless the user explicitly chooses a platform model.

### Balance composition

Expose distinct server-computed fields:
- `paidCredits` — purchased, non-expiring credits
- `rewardCredits` — rewarded-ad balance
- `referralCredits` — referral balance
- `totalAvailableCredits` — sum of spendable balances, only if all three sources are consumed atomically and consistently

Do not merge these into one mutable number while the sources have different Firestore rules and spending paths.

## Required deployment configuration

Before implementing the server writer, configure a dedicated Firebase service account for the server runtime:
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY` (PEM; store only in Vercel encrypted environment variables)
- `FIREBASE_PROJECT_ID`

Grant the service account only the minimum Firestore permissions needed. Never expose these values via `NEXT_PUBLIC_*`, client bundles, logs, or API responses. Keep Firebase client security rules denying all client writes to wallet and transaction documents.

## Safe rollout sequence

1. Add and test the Admin SDK/REST writer in server-only code.
2. Add wallet read API and update billing snapshot to read canonical Firestore wallet balance.
3. Add Razorpay order persistence and atomic webhook/payment verification posting.
4. Add Stripe webhook posting using the same ledger writer; stop using Stripe customer metadata as the canonical balance.
5. Add server-side idempotent credit spending and migrate existing ad/referral paths only after their own atomic semantics are tested.
6. Backfill any existing paid balances with auditable migration transactions.
7. Test duplicate webhooks, concurrent payments, refunds, failed writes, expired subscriptions and Vercel multi-instance behavior.
8. Enable live gateways only after all tests pass and a successful end-to-end test-mode purchase/refund.

## Explicit safety gate

Do not remove the current payment pause, enable live Razorpay/Stripe, or advertise paid credits as production-ready until the durable wallet, ledger, idempotent spending, refund path, and provider webhook tests are complete. The existing in-memory Razorpay balance must not be treated as authoritative.
