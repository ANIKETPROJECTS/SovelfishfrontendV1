import assert from "node:assert/strict";
import test from "node:test";
import { getOrderDisplayLines, getOrderItemsSubtotal } from "./orderItems";

test("order display includes add-ons as separate lines with independent quantities", () => {
  const items = [{
    productId: "fish-1",
    name: "Bombil",
    price: 275,
    quantity: 1,
    addOns: [{
      addOnProductId: "mix-1",
      name: "Ready-to-Cook Prawns Curry Mix",
      price: 225,
      quantity: 1,
    }],
  }];

  assert.deepEqual(getOrderDisplayLines(items), [
    {
      key: "0:product",
      productId: "fish-1",
      name: "Bombil",
      price: 275,
      quantity: 1,
      imageUrl: null,
      isAddOn: false,
    },
    {
      key: "0:add-on:mix-1:0",
      productId: "mix-1",
      name: "Ready-to-Cook Prawns Curry Mix",
      price: 225,
      quantity: 1,
      imageUrl: null,
      isAddOn: true,
    },
  ]);
  assert.equal(getOrderItemsSubtotal(items), 500);
});

test("add-on quantity is not multiplied by the parent product quantity", () => {
  assert.equal(getOrderItemsSubtotal([{
    name: "Pomfret",
    price: 275,
    quantity: 2,
    addOns: [{ addOnProductId: "mix-1", name: "Curry Mix", price: 225, quantity: 1 }],
  }]), 775);
});

test("invalid add-on snapshots are omitted instead of displaying an incorrect price", () => {
  const lines = getOrderDisplayLines([{
    name: "Pomfret",
    price: 275,
    quantity: 1,
    addOns: [{ addOnProductId: "mix-1", name: "Curry Mix", price: null, quantity: 1 }],
  }]);
  assert.equal(lines.length, 1);
  assert.equal(getOrderItemsSubtotal([{
    name: "Pomfret",
    price: 275,
    quantity: 1,
    addOns: [{ addOnProductId: "mix-1", name: "Curry Mix", price: null, quantity: 1 }],
  }]), 275);
});
