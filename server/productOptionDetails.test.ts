import test from "node:test";
import assert from "node:assert/strict";
import { resolveOrderItemOptionDetails } from "./productOptionDetails";
import { getBulkOptionId } from "../shared/bulkOptionIdentity";

test("standard variants take pieces and serves from the selected product record", () => {
  const result = resolveOrderItemOptionDetails(
    [{ productId: "variant-1", pieces: "tampered", serves: "tampered" }],
    [{ _id: "variant-1", name: "Variant", pieces: "5 pieces", serves: "Serves 2" }],
  );
  assert.equal(result.error, null);
  assert.equal(result.items[0].pieces, "5 pieces");
  assert.equal(result.items[0].serves, "Serves 2");
});

test("bulk options use exact option identity, not the parent product values", () => {
  const product = {
    _id: "fish-1",
    name: "Pomfret",
    fishInventoryMode: "bulk_portions",
    pieces: "old parent pieces",
    serves: "old parent serves",
    bulkPortionOptions: [
      { weightKg: 1, pieces: "4 pieces", serves: "Serves 2" },
      { weightKg: 1, pieces: "8 pieces", serves: "Serves 4" },
    ],
  };
  const secondOptionId = getBulkOptionId(product.bulkPortionOptions[1], 1);
  const result = resolveOrderItemOptionDetails(
    [{
      productId: "fish-1",
      weightKgPerUnit: 1,
      bulkOptionId: secondOptionId,
      pieces: "not trusted",
      serves: "not trusted",
    }],
    [product],
  );
  assert.equal(result.error, null);
  assert.equal(result.items[0].pieces, "8 pieces");
  assert.equal(result.items[0].serves, "Serves 4");
  assert.equal(result.items[0].inventoryBatchId, null);
});

test("configured bulk options remain valid for preorder when their stock is zero", () => {
  const product = {
    _id: "prawns-zero-stock",
    name: "Prawns",
    fishInventoryMode: "bulk_portions",
    bulkPortionOptions: [
      { weightKg: 0.5, price: 350, availableQuantity: 0, pieces: "10 pieces", serves: "2" },
    ],
  };
  const result = resolveOrderItemOptionDetails(
    [{
      productId: "prawns-zero-stock",
      weightKgPerUnit: 0.5,
      bulkOptionId: getBulkOptionId(product.bulkPortionOptions[0], 0),
    }],
    [product],
  );
  assert.equal(result.error, null);
  assert.equal(result.items[0].bulkOptionId, getBulkOptionId(product.bulkPortionOptions[0], 0));
  assert.equal(result.items[0].pieces, "10 pieces");
  assert.equal(result.items[0].serves, "2");
});

test("individual-fish products keep their configured per-piece line without invented weight choices", () => {
  const result = resolveOrderItemOptionDetails(
    [{ productId: "fish-piece", quantity: 2, price: 120 }],
    [{ _id: "fish-piece", name: "Mandeli", pieces: "8 pieces", serves: "3" }],
  );
  assert.equal(result.error, null);
  assert.equal(result.items[0].weightKgPerUnit, undefined);
  assert.equal(result.items[0].bulkOptionId, null);
  assert.equal(result.items[0].pieces, "8 pieces");
  assert.equal(result.items[0].serves, "3");
});

test("whole fish snapshots details and ID from the selected batch", () => {
  const result = resolveOrderItemOptionDetails(
    [{ productId: "fish-2", fishBatchId: "batch-b" }],
    [{
      _id: "fish-2",
      name: "Rawas",
      fishInventoryMode: "whole_fish",
      pieces: "parent pieces",
      serves: "parent serves",
      batches: [
        { _id: "batch-a", batchNumber: "A", pieces: "2 pieces", serves: "Serves 1" },
        { _id: "batch-b", batchNumber: "B", pieces: "4 pieces", serves: "Serves 3" },
      ],
    }],
  );
  assert.equal(result.error, null);
  assert.equal(result.items[0].inventoryBatchId, "batch-b");
  assert.equal(result.items[0].fishBatchId, "batch-b");
  assert.equal(result.items[0].batchNumber, "B");
  assert.equal(result.items[0].pieces, "4 pieces");
  assert.equal(result.items[0].serves, "Serves 3");
});

test("missing option details stay empty rather than falling back to parent values", () => {
  const result = resolveOrderItemOptionDetails(
    [{ productId: "fish-3", weightKgPerUnit: 0.5, bulkOptionId: "index:0" }],
    [{
      _id: "fish-3",
      fishInventoryMode: "bulk_portions",
      pieces: "stale parent pieces",
      serves: "stale parent serves",
      bulkPortionOptions: [{ weightKg: 0.5 }],
    }],
  );
  assert.equal(result.error, null);
  assert.equal(result.items[0].pieces, null);
  assert.equal(result.items[0].serves, null);
});

test("whole fish preorders succeed even when no current batch exists", () => {
  const result = resolveOrderItemOptionDetails(
    [{ productId: "fish-empty", quantity: 1 }],
    [{
      _id: "fish-empty",
      name: "Rawas",
      fishInventoryMode: "whole_fish",
      status: "unavailable",
      pieces: "1 whole fish",
      serves: "Serves 3",
      batches: [],
    }],
    [],
    { isPreorder: true },
  );
  assert.equal(result.error, null);
  assert.equal(result.items[0].fishBatchId, null);
  assert.equal(result.items[0].inventoryBatchId, null);
  assert.equal(result.items[0].pieces, "1 whole fish");
  assert.equal(result.items[0].serves, "Serves 3");
});

test("combo snapshots preserve configured included item identity and quantity", () => {
  const result = resolveOrderItemOptionDetails(
    [{ productId: "combo-1", quantity: 1 }],
    [],
    [{
      _id: "combo-1",
      serves: "4",
      includes: [{ productId: "fish-1", label: "Pomfret", quantity: 2 }],
    }],
  );
  assert.equal(result.error, null);
  assert.deepEqual(result.items[0].comboIncludes, [
    { productId: "fish-1", label: "Pomfret", quantity: 2 },
  ]);
});

test("combo snapshots preserve selected cutting methods by included product", () => {
  const result = resolveOrderItemOptionDetails(
    [{
      productId: "combo-1",
      quantity: 1,
      comboIncludes: [
        { productId: "fish-1", label: "Pomfret", quantity: 1, cuttingMethods: ["Fillet"] },
        { productId: "fish-2", label: "Bombil", quantity: 2, cuttingMethods: ["Cleaned"] },
      ],
    }],
    [],
    [{
      _id: "combo-1",
      includes: [
        { productId: "fish-1", label: "Pomfret", quantity: 1 },
        { productId: "fish-2", label: "Bombil", quantity: 2 },
      ],
    }],
  );

  assert.equal(result.error, null);
  assert.deepEqual(
    result.items[0].comboIncludes.map((include: any) => include.cuttingMethods),
    [["Fillet"], ["Cleaned"]],
  );
});
