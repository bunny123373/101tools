# Firestore Security Specification — Balu Tools

## Phase 0: Data Invariants & Access Model
- **Default Deny**: Root wildcard match rejects all reads and writes unless explicitly matched.
- **Verified Authentication**: All client reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
- **Admin Authority**: Bootstrapped admin email (`steveharringtone999@gmail.com`) or existence of `/admins/{request.auth.uid}` (read-only registry, never client-writable).
- **Private User Data**:
  - `/users/{userId}`: Owner or Admin `get`/`delete`; Admin-only `list`; Owner-only `create`/`update` with immutable `uid`/`createdAt` and strict key whitelist.
  - `/users/{userId}/history/{entryId}`: Owner or Admin `get`/`list`/`delete`; Owner-only immutable `create` gated by parent user document existence (`existsAfter`/`exists`). Metadata-only (no file contents).
- **Tool Requests (`/toolRequests/{requestId}`)**:
  - Owner or Admin `get`/`list`/`delete`.
  - Verified user `create` with `ownerId == request.auth.uid`, initial `status == 'pending'`, server timestamps.
  - Tiered `update`: Admin may update only `status` + `updatedAt`; Owner may edit `toolName`/`description`/`reason`/`updatedAt` only while `status == 'pending'`.
- **Contact Messages (`/contactMessages/{messageId}`)**:
  - Owner or Admin `get`/`list`; Verified user `create` with `ownerId == request.auth.uid`; immutable (`update: false`); Admin-only `delete`.

## Phase 5: Adversarial Red-Team Checklist (Dirty Dozen)
1. Unauthenticated read/write -> Denied by default-deny and `isVerifiedSignedIn()`.
2. Unverified email token -> Denied by `request.auth.token.email_verified == true`.
3. Cross-user profile read/list/update -> Denied (`request.auth.uid == userId`, `list: isAdmin()`).
4. Client self-promotion via `/admins/{uid}` -> Denied (`create/update/delete: false`).
5. Privilege escalation on `/toolRequests` (setting `status: 'completed'` on create or owner update) -> Denied (`incoming().status == 'pending'` on create, `affectedKeys().hasOnly(['toolName', 'description', 'reason', 'updatedAt'])` on owner update).
6. Field-injection / schema drift -> Denied by `hasAll` + `hasOnly` blueprint validators on both `create` and `update`.
7. Timestamp spoofing (`createdAt` / `updatedAt`) -> Denied (`== request.time` on create/update, `createdAt == existing().createdAt` on update).
8. Oversized strings / unbounded arrays -> Denied by `.size()` caps on all strings and `favoriteIds.size() <= 120`.
9. Path traversal / malformed doc IDs -> Denied by `isValidId()` regex `^[a-zA-Z0-9_\-]+$`.
10. Orphaned history entries -> Denied by parent `exists`/`existsAfter` master gate.
11. Mutating contact messages after send -> Denied (`allow update: if false`).
12. Unscoped collection list queries -> Denied (`list` enforces `resource.data.ownerId == request.auth.uid || isAdmin()`).
13. Decrementing or deleting `/users/{uid}/usage/current` to reset AI quota -> Denied (`allow delete: if false`; same-period updates require `incoming().aiMonthly >= existing().aiMonthly` and `<= existing().aiMonthly + 1`; rollover requires strictly newer `monthKey`/`dayKey`).
14. Spoofing a future/backward period key or shadow field on `/users/{uid}/usage/current` -> Denied by `isValidUsageRecord` (`hasAll` + `hasOnly`, regex `YYYY-MM-DD` / `YYYY-MM`, `updatedAt == request.time`, and exact UTC match `dayKey == utcDayKey(request.time)` & `monthKey == utcMonthKey(request.time)`).
15. Client self-upgrading subscriber tier via `/users/{uid}/entitlements/current` -> Denied (`allow create, update, delete: if false` — strictly system-managed out-of-band).
16. Exceeding per-tier monthly AI ceiling (`free`: 50, `pro`: 2,000, `business`: 20,000) or daily heavy-op ceiling (`free`: 10, `pro`: 500, `business`: 5,000) -> Denied by `tierAiMonthlyLimit(getSubscriberPlan(userId))` and `tierDailyOpsLimit(getSubscriberPlan(userId))` on any counter increment.
17. Canceled, `past_due`, `incomplete`, missing, or mismatched `ownerId` entitlement document -> Fails closed to `'free'` tier limits (50 AI / mo, 10 heavy ops / day).
18. Resource-poisoning integers above Business tier caps (`aiMonthly > 20000` or `dailyOps > 5000`) -> Rejected statically inside `isValidUsageRecord` before any `get()`/`exists()` DB lookup runs.
19. Decrementing or poisoning `tokensMonthly` -> Denied by optional non-negative int check (`<= 50000000`), single-write jump cap (`<= 100000`), and monotonic same-month enforcement (`>= existing`).
20. Non-admin `collectionGroup('entitlements')` query -> Denied by `match /{path=**}/entitlements/{entitlementId} { allow list: if isAdmin() && resource.data.ownerId is string; }`.
21. Non-admin read or write to `/adminSettings/creditAlerts` -> Denied (`isAdmin()` required on `get`, `create`, `update`; `list, delete: false`).
22. Invalid alert threshold values (negative tokens, `quotaUtilizationPct > 100`, malformed email, shadow fields) -> Denied by `isValidCreditAlertConfig(incoming())` (`hasAll` + `hasOnly`, email regex, bounded ints).
23. Spoofing `updatedBy` or `updatedAt` on `/adminSettings/creditAlerts` -> Denied (`updatedBy == request.auth.uid`, `updatedAt == request.time`).
24. Client tampering with paid wallet balance (`/users/{uid}/wallet/current`) -> Denied (`allow list, create, update, delete: if false`; owner/admin `get` only).
25. Mutating or deleting append-only ledger rows (`/users/{uid}/walletTransactions/{txId}`) -> Denied (`allow create, update, delete: if false`; owner/admin `get`/`list` scoped to `ownerId == userId`).
26. Forging or altering `/billingOrders/{orderId}` from a client -> Denied (`allow create, update, delete: if false`; owner/admin `get`, admin-only `list`).
27. Probing or forging `/billingPayments/{paymentKey}` uniqueness locks -> Denied (`allow read, write: if false`).
28. Double-crediting payments or replaying a payment ID across orders/users -> Prevented server-side by atomic Firestore REST transactions with `currentDocument: { exists: false }` preconditions on `billingPayments/{provider}_{paymentId}` and `walletTransactions/pay_{provider}_{paymentId}`, plus owner/provider/amount/currency validation.
29. Enabling hosted payment gateways without verified Admin wallet credentials -> Blocked fail-closed by `isBillingRuntimePaused()` (`isPaymentGatewaysPaused() || !isWalletAdminConfigured()`); Stripe webhooks return HTTP `503` (`retryable: true`) and Razorpay webhooks return HTTP `503`.
30. Leaking credentials, signatures, or emails inside ledger metadata -> Stripped by `sanitizeMetadata()` prior to persisting any transaction row.
