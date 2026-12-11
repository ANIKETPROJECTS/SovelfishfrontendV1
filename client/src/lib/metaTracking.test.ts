import { test } from "node:test";
import assert from "node:assert/strict";
import { captureAttribution, getAttribution, trackPurchase } from "./metaTracking";
import { insertOrderRequestSchema } from "../../../shared/schema";

test("attribution is captured, bounded and expires after seven days", () => {
  const values = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  captureAttribution(`?utm_source=meta&utm_campaign=test&fbclid=${"x".repeat(300)}`);
  assert.equal(getAttribution()?.utm_source, "meta");
  assert.equal((getAttribution()?.fbclid as string).length, 255);
  captureAttribution("");
  assert.equal(getAttribution()?.utm_campaign, "test");
  const saved = JSON.parse(values.get("fsx_attr")!);
  values.set("fsx_attr", JSON.stringify({ ...saved, ts: Date.now() - 8 * 86400000 }));
  assert.equal(getAttribution(), undefined);
});

test("purchase sends one event per order with its final value", () => {
  const values = new Map<string, string>();
  const calls: any[] = [];
  (globalThis as any).localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  (globalThis as any).window = { fbq: (...args: any[]) => calls.push(args) };
  trackPurchase({ orderId: "FTW123", total: 1200 });
  trackPurchase({ orderId: "FTW123", total: 1200 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], "Purchase");
  assert.deepEqual(calls[0][2], { value: 1200, currency: "INR", content_type: "product" });
  assert.deepEqual(calls[0][3], { eventID: "FTW123" });
});

test("order validation preserves attribution", () => {
  const result = insertOrderRequestSchema.safeParse({
    customerName: "Test", phone: "123", deliveryArea: "Test", address: "Test",
    items: [{ productId: "1", quantity: 1, name: "Fish", price: 10 }],
    attribution: { utm_source: "meta", utm_campaign: "test", ts: Date.now() },
  });
  assert.equal(result.success, true);
  if (result.success) assert.equal(result.data.attribution?.utm_campaign, "test");
});
