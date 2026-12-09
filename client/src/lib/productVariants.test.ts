import assert from "node:assert/strict";
import test from "node:test";
import { canChoosePreorderWeight } from "./productVariants";

test("preorder weight selection is available for configured bulk-by-weight products", () => {
  assert.equal(canChoosePreorderWeight({
    fishInventoryMode: "bulk_portions",
    wholeFishInventory: false,
    bulkSaleOptions: [{ weightKg: 0.5, label: "500 g", price: 750, availableQuantity: 0 }],
  }), true);
});

test("preorder weight selection is hidden for whole fish and per-piece products", () => {
  assert.equal(canChoosePreorderWeight({
    fishInventoryMode: "whole_fish",
    wholeFishInventory: true,
    bulkSaleOptions: [],
  }), false);
  assert.equal(canChoosePreorderWeight({
    fishInventoryMode: "standard",
    wholeFishInventory: false,
    bulkSaleOptions: [],
  }), false);
});
