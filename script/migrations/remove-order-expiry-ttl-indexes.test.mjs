import assert from "node:assert/strict";
import test from "node:test";
import {
  ORDER_EXPIRY_TTL_INDEX_NAMES,
  removeOrderExpiryTtlIndexes,
} from "./remove-order-expiry-ttl-indexes.mjs";

test("order TTL index migration drops only the named indexes and is repeatable", async () => {
  const indexes = [
    { name: "_id_" },
    { name: "expire_pending_razorpay_orders", expireAfterSeconds: 0 },
    { name: "expire_failed_online_orders", expireAfterSeconds: 0 },
    { name: "expire_temporary_payment_records", expireAfterSeconds: 86400 },
    { name: "uniq_phonepe_order_id", unique: true },
  ];
  const dropped = [];
  const collection = {
    listIndexes() {
      return { toArray: async () => [...indexes] };
    },
    async dropIndex(name) {
      dropped.push(name);
      const index = indexes.findIndex((entry) => entry.name === name);
      if (index >= 0) indexes.splice(index, 1);
    },
  };

  assert.deepEqual(await removeOrderExpiryTtlIndexes(collection), ORDER_EXPIRY_TTL_INDEX_NAMES);
  assert.deepEqual(await removeOrderExpiryTtlIndexes(collection), []);
  assert.deepEqual(dropped, ORDER_EXPIRY_TTL_INDEX_NAMES);
  assert.deepEqual(indexes.map((index) => index.name), [
    "_id_",
    "expire_temporary_payment_records",
    "uniq_phonepe_order_id",
  ]);
});
