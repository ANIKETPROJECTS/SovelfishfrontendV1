import assert from "node:assert/strict";
import test from "node:test";
import { cleanupExpiredPaymentRecords } from "./paymentExpiryCleanup";

const now = new Date("2026-12-22T10:00:00.000Z");

function matches(document: Record<string, any>, filter: Record<string, any>) {
  return Object.entries(filter).every(([key, expected]) => {
    const actual = document[key];
    if (expected instanceof RegExp) return expected.test(String(actual ?? ""));
    if (expected && typeof expected === "object" && "$lte" in expected) {
      return new Date(actual).getTime() <= new Date(expected.$lte).getTime();
    }
    if (expected && typeof expected === "object" && "$in" in expected) {
      return expected.$in.includes(actual);
    }
    return actual === expected;
  });
}

function makePendingModel(documents: Record<string, any>[]) {
  return {
    async deleteMany(filter: Record<string, any>) {
      for (let index = documents.length - 1; index >= 0; index -= 1) {
        if (matches(documents[index], filter)) documents.splice(index, 1);
      }
    },
    async updateMany(filter: Record<string, any>, update: Record<string, any>) {
      for (const document of documents) {
        if (matches(document, filter)) Object.assign(document, update.$set);
      }
    },
  };
}

test("expiry cleanup retains saved expired and failed orders and expires temporary payment records", async () => {
  const savedOrders = [
    {
      orderId: "#FTW202612221",
      source: "online",
      paymentStatus: "pending",
      pendingPaymentExpiresAt: new Date(now.getTime() - 1),
      razorpayOrderId: "rzp-expired",
    },
    {
      orderId: "#FTW202612222",
      source: "online",
      paymentStatus: "failed",
      failedPaymentCleanupAt: new Date(now.getTime() - 1),
      phonepeOrderId: "FSX_failed",
    },
  ];
  const razorpayAttempts = [
    {
      razorpayOrderId: "RZP_INIT_abandoned",
      finalizationStatus: "initiating",
      createdAt: new Date(now.getTime() - 3 * 60 * 1000),
    },
    {
      razorpayOrderId: "rzp-expired",
      finalizationStatus: "pending",
      createdAt: now,
      pendingPaymentExpiresAt: new Date(now.getTime() - 1),
    },
  ];
  const phonepeAttempts = [
    {
      phonepeOrderId: "FSX_INIT_abandoned",
      status: "initiating",
      finalizationStatus: "pending",
      createdAt: new Date(now.getTime() - 3 * 60 * 1000),
    },
    {
      phonepeOrderId: "FSX_failed",
      status: "failed",
      finalizationStatus: "failed",
      createdAt: now,
      pendingPaymentExpiresAt: new Date(now.getTime() - 1),
    },
    {
      phonepeOrderId: "FSX_expired",
      status: "pending",
      finalizationStatus: "pending",
      createdAt: now,
      pendingPaymentExpiresAt: new Date(now.getTime() - 1),
    },
  ];
  const originalOrders = structuredClone(savedOrders);
  const pendingRazorpayModel = makePendingModel(razorpayAttempts);
  const pendingPhonePeModel = makePendingModel(phonepeAttempts);

  await cleanupExpiredPaymentRecords({
    PendingCheckoutModel: pendingRazorpayModel,
    PhonePePendingCheckoutModel: pendingPhonePeModel,
  }, now);

  assert.deepEqual(savedOrders, originalOrders);
  assert.equal(razorpayAttempts.some((attempt) => attempt.razorpayOrderId === "RZP_INIT_abandoned"), false);
  assert.equal(razorpayAttempts.find((attempt) => attempt.razorpayOrderId === "rzp-expired")?.finalizationStatus, "expired");
  assert.equal(phonepeAttempts.some((attempt) => attempt.phonepeOrderId === "FSX_INIT_abandoned"), false);
  assert.equal(phonepeAttempts.find((attempt) => attempt.phonepeOrderId === "FSX_expired")?.finalizationStatus, "expired");
  assert.equal(phonepeAttempts.find((attempt) => attempt.phonepeOrderId === "FSX_expired")?.status, "expired");
  assert.equal(phonepeAttempts.find((attempt) => attempt.phonepeOrderId === "FSX_failed")?.finalizationStatus, "failed");
});
