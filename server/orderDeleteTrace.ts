import mongoose from "mongoose";

// Temporary diagnostics: only field names from this allowlist and query
// operators are shown. All values and other field names are redacted.
const safeKeys = new Set([
  "_id", "orderId", "razorpayOrderId", "phonepeOrderId", "paymentStatus",
  "status", "isDeleted", "pendingPaymentExpiresAt", "failedPaymentCleanupAt",
  "createdAt", "updatedAt",
  "$and", "$or", "$nor", "$not", "$eq", "$ne", "$in", "$nin",
  "$lt", "$lte", "$gt", "$gte", "$exists",
]);

function filterShape(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== "object") return "[redacted]";
  if (depth >= 8 || seen.has(value)) return "[redacted]";
  if (Array.isArray(value)) {
    seen.add(value);
    return value.slice(0, 30).map((item) => filterShape(item, depth + 1, seen));
  }
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    return "[redacted]";
  }
  seen.add(value);
  const result: Record<string, unknown> = Object.create(null);
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value)).slice(0, 50)) {
    const safeKey = safeKeys.has(key) ? key : "[redacted-field]";
    result[safeKey] = "value" in descriptor
      ? filterShape(descriptor.value, depth + 1, seen)
      : "[redacted]";
  }
  return result;
}

function safeStack(): string[] {
  const root = `${process.cwd().replace(/\/$/, "")}/`;
  return (new Error().stack ?? "").split("\n").slice(1).map((frame) => {
    const match = frame.match(/(?:\(|at )((?:file:\/\/)?\/[^()\n]+|node:[^()\n]+):(\d+):(\d+)\)?$/);
    if (!match) return "[external frame]";
    const location = match[1].replace(/^file:\/\//, "");
    if (location.startsWith(root)) return `${location.slice(root.length)}:${match[2]}:${match[3]}`;
    if (location.startsWith("node:internal/")) return `${location}:${match[2]}:${match[3]}`;
    return "[external frame]";
  });
}

export function installOrderDeleteTrace() {
  const prototype = mongoose.mongo.Collection.prototype as any;
  const marker = Symbol.for("freshstock.orderDeleteTrace");
  if (prototype[marker]) return;
  Object.defineProperty(prototype, marker, { value: true });

  for (const method of ["deleteOne", "deleteMany", "findOneAndDelete", "bulkWrite"] as const) {
    const original = prototype[method];
    prototype[method] = function (this: any, ...args: any[]) {
      try {
        if (this.dbName === "orders" && this.collectionName === "orders") {
          const filters = method === "bulkWrite"
            ? (Array.isArray(args[0]) ? args[0].flatMap((operation: any) =>
                operation?.deleteOne ? [operation.deleteOne.filter] :
                operation?.deleteMany ? [operation.deleteMany.filter] : []) : [])
            : [args[0]];
          if (filters.length) {
            console.log(`[ORDER-DELETE-TRACE] ${JSON.stringify({
              timestamp: new Date().toISOString(),
              method,
              filter: method === "bulkWrite" ? filters.map((f: unknown) => filterShape(f)) : filterShape(filters[0]),
              stack: safeStack(),
            })}`);
          }
        }
      } catch {
        // Diagnostics must never prevent or change a database operation.
      }
      return original.apply(this, args);
    };
  }
  console.log("[ORDER-DELETE-TRACE] active");
}

installOrderDeleteTrace();
