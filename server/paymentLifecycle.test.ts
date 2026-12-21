import assert from "node:assert/strict";
import test from "node:test";
import {
  canCompletePendingPayment,
  createFailedPaymentCleanupAt,
  createPendingPaymentExpiry,
  FAILED_PAYMENT_CLEANUP_GRACE_MS,
  ONLINE_PAYMENT_PENDING_WINDOW_MS,
} from "./paymentLifecycle";

test("online payment expiry is ten minutes from the server order creation time", () => {
  const createdAt = new Date("2026-12-21T10:00:00.000Z");
  assert.equal(
    createPendingPaymentExpiry(createdAt).getTime() - createdAt.getTime(),
    ONLINE_PAYMENT_PENDING_WINDOW_MS,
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
});

test("failed payment cleanup grace starts at the backend failure timestamp", () => {
  const failedAt = new Date("2026-12-21T10:00:00.000Z");
  assert.equal(
    createFailedPaymentCleanupAt(failedAt).getTime() - failedAt.getTime(),
    FAILED_PAYMENT_CLEANUP_GRACE_MS,
  );
});
