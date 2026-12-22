import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

test("traces Mongoose and raw driver deletes without a database or private filter values", async () => {
  const proto = mongoose.mongo.Collection.prototype as any;
  const methods = ["deleteOne", "deleteMany", "findOneAndDelete", "bulkWrite"];
  const originals = new Map(methods.map((method) => [method, proto[method]]));
  const calls: string[] = [];
  const logs: string[] = [];
  const originalLog = console.log;
  for (const method of methods) {
    proto[method] = function (..._args: unknown[]) {
      calls.push(method);
      return Promise.resolve({ acknowledged: true });
    };
  }
  console.log = (...args: unknown[]) => { logs.push(args.join(" ")); };

  try {
    await import("./orderDeleteTrace");
    assert.equal(logs.shift(), "[ORDER-DELETE-TRACE] active");
    const orders = new mongoose.mongo.Collection({ databaseName: "orders" } as any, "orders");
    const otherDb = new mongoose.mongo.Collection({ databaseName: "other" } as any, "orders");
    const otherCollection = new mongoose.mongo.Collection({ databaseName: "orders" } as any, "pendingcheckouts");
    const privateFilter = { paymentStatus: "failed", customerName: "SECRET CUSTOMER", phone: "SECRET PHONE", _id: "SECRET ID" };
    await orders.deleteOne(privateFilter);
    await orders.deleteMany(privateFilter);
    await orders.findOneAndDelete(privateFilter);
    await orders.bulkWrite([
      { updateOne: { filter: {}, update: { $set: { status: "x" } } } },
      { deleteOne: { filter: privateFilter } },
      { deleteMany: { filter: { isDeleted: true } } },
    ]);
    await orders.bulkWrite([{ updateOne: { filter: {}, update: { $set: { status: "x" } } } }]);
    await otherDb.deleteOne(privateFilter);
    await otherCollection.deleteOne(privateFilter);

    // Exercise the actual Mongoose query path, backed by a fake collection.
    const connection = mongoose.createConnection();
    connection.readyState = 1;
    (connection as any).db = { collection: () => orders };
    const model = connection.model("TraceOrder", new mongoose.Schema({}, { strict: false, bufferCommands: false }), "orders");
    await model.deleteOne({ paymentStatus: "failed", customerName: "SECRET CUSTOMER" });

    assert.deepEqual(calls, ["deleteOne", "deleteMany", "findOneAndDelete", "bulkWrite", "bulkWrite", "deleteOne", "deleteOne", "deleteOne"]);
    assert.equal(logs.length, 5);
    for (const line of logs) {
      assert.ok(line.startsWith("[ORDER-DELETE-TRACE] "));
      assert.doesNotMatch(line, /SECRET|customerName|phone"/);
      const entry = JSON.parse(line.slice("[ORDER-DELETE-TRACE] ".length));
      assert.ok(!Number.isNaN(Date.parse(entry.timestamp)));
      assert.ok(Array.isArray(entry.stack) && entry.stack.length > 0);
      assert.ok(entry.filter);
    }
    assert.deepEqual(logs.map((line) => JSON.parse(line.slice("[ORDER-DELETE-TRACE] ".length)).method),
      ["deleteOne", "deleteMany", "findOneAndDelete", "bulkWrite", "deleteOne"]);
  } finally {
    console.log = originalLog;
    for (const [method, original] of originals) proto[method] = original;
  }
});
