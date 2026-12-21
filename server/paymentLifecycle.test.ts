import assert from "node:assert/strict";
import test from "node:test";
import {
  canCompletePendingPayment,
  createPaymentAttemptFingerprint,
  createFailedPaymentCleanupAt,
  createPendingPaymentExpiry,
  evaluatePaymentAttemptReuse,
  isDefinitiveProviderFailure,
  FAILED_PAYMENT_CLEANUP_GRACE_MS,
  isValidClientAttemptId,
  ONLINE_PAYMENT_PENDING_WINDOW_MS,
} from "./paymentLifecycle";

test("online payment expiry is ten minutes from the server order creation time", () => {
  const createdAt = new Date("2026-12-21T10:00:00.000Z");
  assert.equal(
    createPendingPaymentExpiry(createdAt).getTime() - createdAt.getTime(),
    ONLINE_PAYMENT_PENDING_WINDOW_MS,
  );
});

test("client attempt IDs are validated and fingerprints bind amount to the order payload", () => {
  assert.equal(isValidClientAttemptId("a".repeat(32)), true);
  assert.equal(isValidClientAttemptId("short"), false);
  assert.notEqual(
    createPaymentAttemptFingerprint(10000, { items: ["fish"] }),
    createPaymentAttemptFingerprint(10001, { items: ["fish"] }),
  );
  assert.notEqual(
    createPaymentAttemptFingerprint(10000, { items: ["fish"] }),
    createPaymentAttemptFingerprint(10000, { items: ["prawns"] }),
  );
});

test("pending payment can complete only before its authoritative expiry", () => {
  const pending = {
    paymentStatus: "pending",
    pendingPaymentExpiresAt: new Date("2026-12-21T10:10:00.000Z"),
  };
  assert.equal(canCompletePendingPayment(pending, new Date("2026-12-21T10:09:59.999Z")), true);
  assert.equal(canCompletePendingPayment(pending, new Date("2026-12-21T10:10:00.000Z")), false);
});

test("failed, expired, and missing-expiry orders cannot transition to paid", () => {
  const expiresAt = new Date("2026-12-21T10:10:00.000Z");
  assert.equal(canCompletePendingPayment({ paymentStatus: "failed", pendingPaymentExpiresAt: expiresAt }), false);
  assert.equal(canCompletePendingPayment({ paymentStatus: "pending", pendingPaymentExpiresAt: expiresAt }, new Date("2026-12-21T10:10:01.000Z")), false);
  assert.equal(canCompletePendingPayment({ paymentStatus: "pending" }), false);
  assert.equal(canCompletePendingPayment(null), false);
});

test("payment retry reuses only the same live attempt and rejects terminal or changed attempts", () => {
  const order = {
    paymentStatus: "pending",
    pendingPaymentExpiresAt: new Date("2026-12-21T10:10:00.000Z"),
  };
  const common = {
    storedPayloadHash: "same-cart",
    requestedPayloadHash: "same-cart",
    providerOrderReady: true,
    finalizationStatus: "pending",
    order,
    now: new Date("2026-12-21T10:05:00.000Z"),
  };
  assert.equal(evaluatePaymentAttemptReuse(common), "reuse");
  assert.equal(
    evaluatePaymentAttemptReuse({ ...common, requestedPayloadHash: "changed-cart" }),
    "payload_mismatch",
  );
  assert.equal(evaluatePaymentAttemptReuse({ ...common, providerOrderReady: false }), "still_preparing");
  assert.equal(evaluatePaymentAttemptReuse({ ...common, finalizationStatus: "processing" }), "still_preparing");
  assert.equal(evaluatePaymentAttemptReuse({ ...common, finalizationStatus: "failed" }), "terminal");
  assert.equal(
    evaluatePaymentAttemptReuse({
      ...common,
      order: { paymentStatus: "pending", pendingPaymentExpiresAt: new Date("2026-12-21T10:04:59.000Z") },
    }),
    "terminal",
  );
});

test("failed payment cleanup grace starts at the backend failure timestamp", () => {
  const failedAt = new Date("2026-12-21T10:00:00.000Z");
  assert.equal(
    createFailedPaymentCleanupAt(failedAt).getTime() - failedAt.getTime(),
    FAILED_PAYMENT_CLEANUP_GRACE_MS,
  );
});

test("unknown and delayed provider results stay pending; explicit failures are terminal", () => {
  for (const status of ["PENDING", "PROCESSING", "CREATED", "AUTHORIZED", "", null]) {
    assert.equal(isDefinitiveProviderFailure(status), false, String(status));
  }
  for (const status of ["FAILED", "EXPIRED", "CANCELLED", "DECLINED"]) {
    assert.equal(isDefinitiveProviderFailure(status), true, status);
  }
});
