import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Run the real initialization block with isolated in-memory model and HTTP
// doubles. This intentionally never connects to a database or payment service.
function initializationBlock() {
  const source = readFileSync(new URL("./routes.ts", import.meta.url), "utf8");
  const start = source.indexOf("      try {\n        const checkout = await client.createPayment({");
  const end = source.indexOf("\n    } catch (error: any) {", start);
  assert.ok(start >= 0 && end > start, "PhonePe initialization block must exist");
  const js = ts.transpileModule(
    `return async function run() {\n${source.slice(start, end)}\n}`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText;
  return new Function(
    "client", "PendingPhonePe", "getOrderModel", "phonepeOrderId", "expectedAmountPaise",
    "returnUrl", "normalizedOrderPayload", "checkoutTotal", "walletAmount", "fetch", "res",
    "orderPayload", "console", js,
  );
}

for (const failure of ["expiry-write", "missing-expiry", "response-read", "expiry-no-match"] as const) {
  for (const paymentStatus of ["pending", "failed", "paid"] as const) {
    test(`PhonePe retains a saved ${paymentStatus} order when ${failure} fails`, async () => {
      const orders: Array<{ phonepeOrderId: string; paymentStatus: string }> = [];
      const attempts = [{ phonepeOrderId: "test-phonepe" }];
      const responses: Array<{ status: number; body: unknown }> = [];
      const PendingPhonePe = {
        async updateOne(_filter: unknown, update: any) {
          if (update.$set.pendingPaymentExpiresAt) {
            if (failure === "expiry-write") throw new Error("simulated expiry write failure");
            if (failure === "expiry-no-match") return { matchedCount: 0 };
          }
          return { matchedCount: 1 };
        },
        async deleteOne(filter: { phonepeOrderId: string }) {
          const index = attempts.findIndex((entry) => entry.phonepeOrderId === filter.phonepeOrderId);
          if (index !== -1) attempts.splice(index, 1);
        },
      };
      const getOrderModel = () => ({
        async deleteOne(filter: { phonepeOrderId: string; paymentStatus: string }) {
          const index = orders.findIndex((entry) =>
            entry.phonepeOrderId === filter.phonepeOrderId && entry.paymentStatus === filter.paymentStatus);
          if (index !== -1) orders.splice(index, 1);
        },
      });
      const fetch = async () => {
        // The order exists before the simulated post-save failure.
        orders.push({ phonepeOrderId: "test-phonepe", paymentStatus });
        return {
          ok: true,
          async json() {
            if (failure === "response-read") throw new Error("simulated response read failure");
            return { pendingPaymentExpiresAt: failure === "missing-expiry" ? "invalid" : "2026-12-22T10:10:00Z" };
          },
        };
      };
      const res = {
        status(status: number) { return { json(body: unknown) { responses.push({ status, body }); } }; },
        json(body: unknown) { responses.push({ status: 200, body }); },
      };
      const run = initializationBlock()(
        { async createPayment() { return { redirectUrl: "https://example.test/pay" }; } },
        PendingPhonePe, getOrderModel, "test-phonepe", 100,
        new URL("https://example.test/"), { payments: [] }, 1, 0, fetch, res, {}, { error() {} },
      );
      await run();
      assert.deepEqual(orders, [{ phonepeOrderId: "test-phonepe", paymentStatus }]);
      assert.deepEqual(attempts, []);
      assert.equal(responses[0]?.status, 503);
    });
  }
}

test("PhonePe preserves the saved order when temporary cleanup also fails", async () => {
  const orders = [{ phonepeOrderId: "test-phonepe", paymentStatus: "pending" }];
  const res = { status() { return { json() {} }; } };
  const run = initializationBlock()(
    { async createPayment() { return { redirectUrl: "https://example.test/pay" }; } },
    {
      async updateOne(_filter: unknown, update: any) {
        if (update.$set.pendingPaymentExpiresAt) throw new Error("expiry write failed");
        return { matchedCount: 1 };
      },
      async deleteOne() { throw new Error("temporary cleanup failed"); },
    },
    () => ({
      async deleteOne() { orders.length = 0; },
    }),
    "test-phonepe", 100, new URL("https://example.test/"), { payments: [] }, 1, 0,
    async () => ({ ok: true, async json() { return { pendingPaymentExpiresAt: "2026-12-22T10:10:00Z" }; } }),
    res, {}, { error() {} },
  );
  await run();
  assert.equal(orders.length, 1);
});
