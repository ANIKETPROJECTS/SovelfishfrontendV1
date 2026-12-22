import mongoose from "mongoose";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
require("../load-env.cjs")();

export const ORDER_EXPIRY_TTL_INDEX_NAMES = [
  "expire_pending_razorpay_orders",
  "expire_failed_online_orders",
];

/**
 * Drop only the legacy TTL indexes that physically delete saved storefront orders.
 * Safe to run repeatedly: indexes that are already absent are ignored.
 */
export async function removeOrderExpiryTtlIndexes(collection) {
  const indexes = await collection.listIndexes().toArray();
  const existingNames = new Set(indexes.map((index) => index.name));
  const droppedNames = [];

  for (const indexName of ORDER_EXPIRY_TTL_INDEX_NAMES) {
    if (!existingNames.has(indexName)) continue;
    await collection.dropIndex(indexName);
    droppedNames.push(indexName);
  }

  return droppedNames;
}

async function runMigration() {
  const mongoUri = process.env.MONGODB_URI?.trim();
  if (!mongoUri) {
    throw new Error("MONGODB_URI must be set to the intended orders database connection.");
  }

  const connection = await mongoose.createConnection(mongoUri, {
    dbName: "orders",
    autoIndex: false,
    autoCreate: false,
  }).asPromise();

  try {
    const db = connection.db;
    if (!db) throw new Error("Connected MongoDB database handle is unavailable.");
    const ordersCollectionExists = await db
      .listCollections({ name: "orders" }, { nameOnly: true })
      .hasNext();
    if (!ordersCollectionExists) {
      console.log("No orders collection found; no indexes were changed.");
      return;
    }

    const dropped = await removeOrderExpiryTtlIndexes(db.collection("orders"));
    console.log(
      dropped.length
        ? `Removed order TTL indexes: ${dropped.join(", ")}`
        : "No targeted order TTL indexes found; no changes were needed.",
    );
  } finally {
    await connection.close();
  }
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : "";
if (invokedPath === import.meta.url) {
  runMigration().catch((error) => {
    console.error(`Could not remove order TTL indexes: ${error.message}`);
    process.exitCode = 1;
  });
}
