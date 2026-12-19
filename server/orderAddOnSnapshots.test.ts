import assert from "node:assert/strict";
import test from "node:test";
import { toOrderAddOnSnapshots } from "./orderAddOnSnapshots";

test("persists validated add-on snapshots with server price and quantity", () => {
  assert.deepEqual(toOrderAddOnSnapshots([{
    addOnProductId: "mix-1",
    isAddOn: true,
    name: "Ready-to-Cook Prawns Curry Mix",
    price: 225,
    quantity: 1,
    unit: "250g pack",
    weight: "250g",
    description: "Freshly prepared",
    imageUrl: "/mix.png",
  }]), [{
    addOnProductId: "mix-1",
    isAddOn: true,
    name: "Ready-to-Cook Prawns Curry Mix",
    price: 225,
    quantity: 1,
    unit: "250g pack",
    weight: "250g",
    description: "Freshly prepared",
    imageUrl: "/mix.png",
  }]);
});

test("does not persist add-ons without validated pricing details", () => {
  assert.throws(
    () => toOrderAddOnSnapshots([{
      addOnProductId: "mix-1",
      name: "Curry Mix",
      price: null,
      quantity: 1,
    }]),
    /server-validated order details/,
  );
  assert.equal(toOrderAddOnSnapshots([]), undefined);
});
