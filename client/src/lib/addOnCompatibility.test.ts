import assert from "node:assert/strict";
import test from "node:test";
import {
  isAddOnCompatible,
  isAddOnLookupCandidate,
  type AddOnMainProduct,
} from "./addOnCompatibility";
import type { AddOnProduct } from "@/hooks/use-add-on-products";

const curryMix: AddOnProduct = {
  id: "mix-1",
  name: "Ready-to-Cook Fish Curry Mix",
  description: null,
  price: 225,
  weight: "250g",
  imageUrl: null,
  compatibleCategories: ["Fish", "Pomfret (200up)"],
  standalonePurchaseAllowed: false,
};

test("Pomfret compatibility follows backend categories without a hardcoded seafood gate", () => {
  const pomfret: AddOnMainProduct = {
    id: "6ae98b72595b9bb2203cc06d",
    category: "Pomfret (200up)",
  };
  assert.equal(isAddOnLookupCandidate(pomfret), true);
  assert.equal(isAddOnCompatible(curryMix, pomfret), true);
});

test("only valid regular product lines are looked up for add-ons", () => {
  assert.equal(isAddOnLookupCandidate({ id: "6ae98b72595b9bb2203cc06d", isCombo: true }), false);
  assert.equal(isAddOnLookupCandidate({ id: "6ae98b72595b9bb2203cc06d", isPreorderCheckout: true }), false);
  assert.equal(isAddOnLookupCandidate({ id: "preview-product", category: "Fish" }), false);
  assert.equal(isAddOnLookupCandidate({ id: "6ae98b72595b9bb2203cc06d", category: "Fish" }), true);
});

test("backend categories keep non-compatible products hidden", () => {
  assert.equal(isAddOnCompatible(curryMix, {
    id: "6ae98b72595b9bb2203cc06d",
    category: "Chicken",
  }), false);
});
