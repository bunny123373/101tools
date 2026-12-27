import assert from "node:assert/strict";
import { CREDIT_PACK_MAP, PLAN_PRICING } from "../lib/billing/catalog";
import { MIN_CREDIT_REVENUE_USD, quoteImageGeneration } from "../lib/ai/image-pricing";
import {
  CreditWalletEngine,
  WalletLedgerError,
  createInMemoryWalletStore,
  paymentIndexKey,
  sanitizeMetadata,
} from "../lib/billing/wallet-ledger";

async function expectWalletError(
  fn: () => Promise<unknown>,
  expectedCode: WalletLedgerError["code"],
): Promise<void> {
  let caught: unknown;
  try {
    await fn();
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof WalletLedgerError, `Expected WalletLedgerError(${expectedCode}), got ${String(caught)}`);
  assert.equal(caught.code, expectedCode);
}

async function run(): Promise<void> {
  const tests: Array<{ name: string; fn: () => Promise<void> }> = [];
  const test = (name: string, fn: () => Promise<void>) => tests.push({ name, fn });

  test("Concurrent credit deductions prevent race conditions and negative balances", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await engine.createOrder({
      orderId: "ord_concurrent_1",
      ownerId: "user_a",
      provider: "razorpay",
      currency: "INR",
      kind: "credits",
      packId: "starter", // 100 credits
    });
    await engine.postVerifiedPayment({
      orderId: "ord_concurrent_1",
      provider: "razorpay",
      paymentId: "pay_concurrent_1",
      amountMinor: 39900,
      currency: "INR",
    });

    const attempts = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        engine
          .spendPaidCredits({
            uid: "user_a",
            amount: 15,
            idempotencyKey: `deduct_${idx}`,
            description: "Concurrent AI run",
          })
          .then((res) => ({ ok: true as const, res }))
          .catch((error: unknown) => ({ ok: false as const, error })),
      ),
    );

    const successes = attempts.filter((a) => a.ok);
    const failures = attempts.filter((a) => !a.ok);
    assert.equal(successes.length, 6); // 6 * 15 = 90 <= 100
    assert.equal(failures.length, 6);
    for (const f of failures) {
      assert.ok(f.error instanceof WalletLedgerError && f.error.code === "insufficient_credits");
    }

    const finalBalance = await engine.getWalletBalance("user_a");
    assert.equal(finalBalance, 10);
    assert.ok(finalBalance >= 0);

    const snap = store.snapshot();
    assert.equal(snap.transactions.size, 7); // 1 purchase + 6 spends
  });

  test("Concurrent duplicate payment webhooks credit exactly once", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await engine.createOrder({
      orderId: "cs_dup_1",
      ownerId: "user_b",
      provider: "stripe",
      currency: "INR",
      kind: "credits",
      packId: "creator", // 500 credits
    });

    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        engine.postVerifiedPayment({
          orderId: "cs_dup_1",
          provider: "stripe",
          paymentId: "pi_dup_1",
          amountMinor: 149900,
          currency: "INR",
        }),
      ),
    );

    const freshCredits = results.filter((r) => !r.alreadyProcessed);
    const duplicates = results.filter((r) => r.alreadyProcessed);
    assert.equal(freshCredits.length, 1);
    assert.equal(duplicates.length, 5);
    assert.equal(await engine.getWalletBalance("user_b"), 500);

    const snap = store.snapshot();
    assert.equal(snap.transactions.size, 1);
    assert.ok(snap.paymentIndexes.has(`billingPayments/${paymentIndexKey("stripe", "pi_dup_1")}`));
  });

  test("Cross-order and cross-user payment replay attacks are rejected", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await engine.createOrder({
      orderId: "ord_victim",
      ownerId: "victim",
      provider: "razorpay",
      currency: "INR",
      kind: "credits",
      packId: "starter",
    });
    await engine.createOrder({
      orderId: "ord_attacker",
      ownerId: "attacker",
      provider: "razorpay",
      currency: "INR",
      kind: "credits",
      packId: "starter",
    });

    await engine.postVerifiedPayment({
      orderId: "ord_victim",
      provider: "razorpay",
      paymentId: "pay_shared_123",
      amountMinor: 39900,
      currency: "INR",
    });

    await expectWalletError(
      () =>
        engine.postVerifiedPayment({
          orderId: "ord_attacker",
          provider: "razorpay",
          paymentId: "pay_shared_123",
          amountMinor: 39900,
          currency: "INR",
        }),
      "payment_replay_mismatch",
    );

    assert.equal(await engine.getWalletBalance("victim"), 100);
    assert.equal(await engine.getWalletBalance("attacker"), 0);
  });

  test("Mismatched amount, currency, owner, or missing order are rejected", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await expectWalletError(
      () =>
        engine.postVerifiedPayment({
          orderId: "ord_missing",
          provider: "stripe",
          paymentId: "pi_missing",
          amountMinor: 500,
          currency: "USD",
        }),
      "order_not_found",
    );

    await engine.createOrder({
      orderId: "ord_check",
      ownerId: "owner_1",
      provider: "stripe",
      currency: "INR",
      kind: "credits",
      packId: "studio",
    });

    await expectWalletError(
      () =>
        engine.postVerifiedPayment({
          orderId: "ord_check",
          provider: "stripe",
          paymentId: "pi_bad_owner",
          expectedOwnerId: "other_user",
          amountMinor: 399900,
          currency: "INR",
        }),
      "owner_mismatch",
    );

    await expectWalletError(
      () =>
        engine.postVerifiedPayment({
          orderId: "ord_check",
          provider: "stripe",
          paymentId: "pi_bad_amount",
          amountMinor: 100,
          currency: "INR",
        }),
      "amount_mismatch",
    );

    await expectWalletError(
      () =>
        engine.postVerifiedPayment({
          orderId: "ord_check",
          provider: "stripe",
          paymentId: "pi_bad_curr",
          amountMinor: 399900,
          currency: "USD",
        }),
      "currency_mismatch",
    );

    assert.equal(await engine.getWalletBalance("owner_1"), 0);
  });

  test("Failed payments mark order failed without crediting and never downgrade paid orders", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await engine.createOrder({
      orderId: "ord_fail_1",
      ownerId: "user_f",
      provider: "razorpay",
      currency: "INR",
      kind: "credits",
      packId: "starter",
    });
    const failed = await engine.markOrderFailed({
      orderId: "ord_fail_1",
      provider: "razorpay",
      reason: "insufficient_funds",
    });
    assert.equal(failed.updated, true);
    assert.equal(failed.order?.status, "failed");
    assert.equal(await engine.getWalletBalance("user_f"), 0);

    // Later retry succeeds on the order.
    const paid = await engine.postVerifiedPayment({
      orderId: "ord_fail_1",
      provider: "razorpay",
      paymentId: "pay_retry_ok",
      amountMinor: 39900,
      currency: "INR",
    });
    assert.equal(paid.order.status, "paid");
    assert.equal(await engine.getWalletBalance("user_f"), 100);

    // Out-of-order delayed payment.failed must NOT downgrade paid order.
    const delayedFail = await engine.markOrderFailed({
      orderId: "ord_fail_1",
      provider: "razorpay",
      reason: "late_webhook",
    });
    assert.equal(delayedFail.updated, false);
    assert.equal(delayedFail.order?.status, "paid");
  });

  test("Refund appends immutable compensating ledger row, prevents replay, and clamps shortfall safely", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await engine.createOrder({
      orderId: "ord_ref_1",
      ownerId: "user_r",
      provider: "stripe",
      currency: "USD",
      kind: "credits",
      packId: "starter", // 100 credits
    });
    await engine.postVerifiedPayment({
      orderId: "ord_ref_1",
      provider: "stripe",
      paymentId: "pi_ref_1",
      amountMinor: 500,
      currency: "USD",
    });
    await engine.spendPaidCredits({
      uid: "user_r",
      amount: 70,
      idempotencyKey: "spend_before_refund",
    });

    const refund1 = await engine.postRefundOrReversal({
      orderId: "ord_ref_1",
      provider: "stripe",
      paymentId: "pi_ref_1",
      refundId: "re_ref_1",
      amountMinor: 500,
      currency: "USD",
      reason: "requested_by_customer",
    });
    assert.equal(refund1.alreadyProcessed, false);
    assert.equal(refund1.creditsDebited, 30);
    assert.equal(refund1.shortfallCredits, 70);
    assert.equal(refund1.order.status, "refunded");
    assert.equal(await engine.getWalletBalance("user_r"), 0);

    // Duplicate refund webhook must be ignored.
    const refundDup = await engine.postRefundOrReversal({
      orderId: "ord_ref_1",
      provider: "stripe",
      paymentId: "pi_ref_1",
      refundId: "re_ref_1",
      amountMinor: 500,
      currency: "USD",
    });
    assert.equal(refundDup.alreadyProcessed, true);

    const snap = store.snapshot();
    assert.equal(snap.transactions.size, 3); // purchase + spend + refund
    const refundTx = Array.from(snap.transactions.values()).find((t) => t.type === "refund");
    assert.ok(refundTx);
    assert.equal(refundTx.deltaCredits, -30);
    assert.equal(refundTx.balanceAfter, 0);
  });

  test("Plan purchase creates durable entitlement and full refund cancels it atomically", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await engine.createOrder({
      orderId: "ord_plan_1",
      ownerId: "user_p",
      provider: "razorpay",
      currency: "INR",
      kind: "plan",
      plan: "pro",
      interval: "monthly",
    });
    const paid = await engine.postVerifiedPayment({
      orderId: "ord_plan_1",
      provider: "razorpay",
      paymentId: "pay_plan_1",
      amountMinor: 69900,
      currency: "INR",
    });
    assert.equal(paid.entitlement?.plan, "pro");
    assert.equal(paid.entitlement?.status, "active");

    const refunded = await engine.postRefundOrReversal({
      orderId: "ord_plan_1",
      provider: "razorpay",
      paymentId: "pay_plan_1",
      refundId: "rfnd_plan_1",
      amountMinor: 69900,
      currency: "INR",
    });
    assert.equal(refunded.entitlement?.plan, "free");
    assert.equal(refunded.entitlement?.status, "canceled");
  });

  test("Idempotent AI spend key prevents double-debit on retry or concurrent call", async () => {
    const store = createInMemoryWalletStore();
    const engine = new CreditWalletEngine(store, () => "2026-12-27T00:00:00.000Z");

    await engine.createOrder({
      orderId: "ord_idem_1",
      ownerId: "user_i",
      provider: "stripe",
      currency: "USD",
      kind: "credits",
      packId: "starter",
    });
    await engine.postVerifiedPayment({
      orderId: "ord_idem_1",
      provider: "stripe",
      paymentId: "pi_idem_1",
      amountMinor: 500,
      currency: "USD",
    });

    const [first, second, third] = await Promise.all([
      engine.spendPaidCredits({ uid: "user_i", amount: 12, idempotencyKey: "req_abc_123" }),
      engine.spendPaidCredits({ uid: "user_i", amount: 12, idempotencyKey: "req_abc_123" }),
      engine.spendPaidCredits({ uid: "user_i", amount: 12, idempotencyKey: "req_abc_123" }),
    ]);

    const fresh = [first, second, third].filter((r) => !r.alreadyProcessed);
    assert.equal(fresh.length, 1);
    assert.equal(await engine.getWalletBalance("user_i"), 88);
  });

  test("Metadata sanitizer strips secret-like keys and emails", async () => {
    const sanitized = sanitizeMetadata({
      method: "upi",
      packId: "creator",
      apiKey: "sk_live_secret",
      webhookSignature: "deadbeef",
      privateKey: "-----BEGIN PRIVATE KEY-----",
      accessToken: "ya29.secret",
      email: "user@example.com",
      ok: true,
      count: 3,
    });
    assert.deepEqual(sanitized, { method: "upi", packId: "creator", ok: true, count: 3 });
  });

  test("Profitable INR/USD catalog pricing and OpenAI image margins are preserved", async () => {
    assert.equal(PLAN_PRICING.pro.INR.monthlyMinor, 69900);
    assert.equal(PLAN_PRICING.pro.INR.yearlyMinor, 649900);
    assert.equal(PLAN_PRICING.business.INR.monthlyMinor, 219900);
    assert.equal(PLAN_PRICING.business.INR.yearlyMinor, 2149900);
    assert.equal(PLAN_PRICING.pro.USD.monthlyMinor, 900);
    assert.equal(PLAN_PRICING.business.USD.monthlyMinor, 2900);

    assert.equal(CREDIT_PACK_MAP.starter.priceMinor.INR, 39900);
    assert.equal(CREDIT_PACK_MAP.creator.priceMinor.INR, 149900);
    assert.equal(CREDIT_PACK_MAP.studio.priceMinor.INR, 399900);
    assert.equal(CREDIT_PACK_MAP.starter.priceMinor.USD, 500);
    assert.equal(CREDIT_PACK_MAP.creator.priceMinor.USD, 1900);
    assert.equal(CREDIT_PACK_MAP.studio.priceMinor.USD, 4900);

    for (const detail of ["low", "medium", "high"] as const) {
      for (const isEdit of [false, true]) {
        const quote = quoteImageGeneration({
          model: "gpt-image-1",
          isEdit,
          detail,
          size: "1024x1024",
        });
        assert.equal(quote.creditsOnly, true);
        assert.ok(
          quote.credits * MIN_CREDIT_REVENUE_USD > quote.estimatedUpstreamCostUsd,
          `Expected positive margin for gpt-image-1 ${detail} edit=${isEdit}`,
        );
      }
    }
  });

  let passed = 0;
  for (const t of tests) {
    await t.fn();
    passed += 1;
    console.log(`PASS  ${t.name}`);
  }
  console.log(`\nSummary: ${passed}/${tests.length} tests passed.`);
}

run().catch((error) => {
  console.error("FAIL:", error);
  process.exit(1);
});
