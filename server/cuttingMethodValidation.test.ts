import test from "node:test";
import assert from "node:assert/strict";
import { validateOrderCuttingMethods } from "./cuttingMethodValidation";

test("combo checkout requires a cutting method for every included product that has choices", () => {
  const error = validateOrderCuttingMethods(
    [{
      productId: "combo-1",
      name: "Fish combo",
      comboIncludes: [
        { productId: "fish-1", label: "Pomfret", cuttingMethods: ["Cleaned"] },
        { productId: "fish-2", label: "Bombil", cuttingMethods: [] },
      ],
    }],
    [
      { _id: "fish-1", name: "Pomfret", cuttingMethods: ["Cleaned", "Whole"] },
      { _id: "fish-2", name: "Bombil", cuttingMethods: ["Cleaned", "Open"] },
    ],
  );

  assert.equal(error, 'Please choose one cutting method for "Bombil" before checkout.');
});

test("combo checkout accepts valid selections independently for each included product", () => {
  const error = validateOrderCuttingMethods(
    [{
      productId: "combo-1",
      name: "Fish combo",
      comboIncludes: [
        { productId: "fish-1", label: "Pomfret", cuttingMethods: ["Cleaned"] },
        { productId: "fish-2", label: "Bombil", cuttingMethods: ["Open"] },
        { productId: "fish-3", label: "Prawns", cuttingMethods: [] },
      ],
    }],
    [
      { _id: "fish-1", name: "Pomfret", cuttingMethods: ["Cleaned", "Whole"] },
      { _id: "fish-2", name: "Bombil", cuttingMethods: ["Cleaned", "Open"] },
      { _id: "fish-3", name: "Prawns", cuttingMethods: [] },
    ],
  );

  assert.equal(error, null);
});

test("combo checkout rejects cutting choices that no longer exist", () => {
  const error = validateOrderCuttingMethods(
    [{
      productId: "combo-1",
      name: "Fish combo",
      comboIncludes: [{ productId: "fish-1", label: "Pomfret", cuttingMethods: ["Cut into stars"] }],
    }],
    [{ _id: "fish-1", name: "Pomfret", cuttingMethods: ["Cleaned", "Whole"] }],
  );

  assert.equal(error, 'The cutting choices for "Pomfret" have changed. Please update your cart and try again.');
});

test("single product cutting choices remain required and validated", () => {
  const missing = validateOrderCuttingMethods(
    [{ productId: "fish-1", name: "Pomfret", cuttingMethods: [] }],
    [{ _id: "fish-1", name: "Pomfret", cuttingMethods: ["Cleaned"] }],
  );
  const valid = validateOrderCuttingMethods(
    [{ productId: "fish-1", name: "Pomfret", cuttingMethods: ["Cleaned"] }],
    [{ _id: "fish-1", name: "Pomfret", cuttingMethods: ["Cleaned"] }],
  );

  assert.match(missing ?? "", /choose one cutting method/);
  assert.equal(valid, null);
});
