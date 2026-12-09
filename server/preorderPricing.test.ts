import test from "node:test";
import assert from "node:assert/strict";
import { getBulkPortionPreorderPrice, getWholeFishPreorderPrice } from "./preorderPricing";

test("zero-stock bulk portions use the saved product rate and configured weight", () => {
  assert.equal(
    getBulkPortionPreorderPrice({ fishPricePerKg: 1400, price: 100, availableQty: 0 }, 0.5),
    700,
  );
});

test("whole-fish preorder price uses the saved per-kg rate, not batch count", () => {
  assert.equal(
    getWholeFishPreorderPrice(
      { fishPricePerKg: 1500, price: 999, quantity: 20 },
      { fishWeightKg: 0.8, fishPricePerKg: 1500, fishPrice: 100, quantity: 0 },
    ),
    1200,
  );
});

test("whole-fish pricing accepts the saved product rate when a batch has no override", () => {
  assert.equal(
    getWholeFishPreorderPrice({ fishPricePerKg: 1250 }, { fishWeightKg: 0.6, quantity: 0 }),
    750,
  );
});
