import assert from "node:assert/strict";
import { test } from "node:test";
import type { ComboItem, Product } from "@shared/schema";
import { resolveComboIncludedVariant } from "./comboIncludedVariant.ts";

test("resolves included product metadata from its weight in the combo name", () => {
  const product = {
    id: "prawns",
    name: "Prawns",
    unit: "per kg",
    price: 700,
    fishInventoryMode: "bulk_portions",
    weightVariants: [
      { label: "500 g", weightKg: 0.5, price: 350, pieces: "18-20", serves: "2", optionId: "index:0" },
      { label: "1 kg", weightKg: 1, price: 700, pieces: "35-40", serves: "4", optionId: "index:1" },
      { label: "2 kg", weightKg: 2, price: 1400, pieces: "75-80", serves: "8", optionId: "index:2" },
    ],
  } as unknown as Product;
  const item: ComboItem = { productId: "prawns", label: "Prawns", quantity: 1 };

  const variant = resolveComboIncludedVariant(
    "1kg Pomfret & 1kg Prawns",
    item,
    product,
  );

  assert.equal(variant?.label, "1 kg");
  assert.equal(variant?.pieces, "35-40");
  assert.equal(variant?.serves, "4");
});

test("matches a product name without its catalog-size suffix", () => {
  const product = {
    id: "pomfret",
    name: "Pomfret (200up)",
    unit: "per kg",
    price: 1500,
    fishInventoryMode: "bulk_portions",
    weightVariants: [
      { label: "500 g", weightKg: 0.5, price: 750, pieces: "2", serves: "2" },
      { label: "1 kg", weightKg: 1, price: 1500, pieces: "4-5", serves: "4" },
      { label: "2 kg", weightKg: 2, price: 3000, pieces: "8-9", serves: "8" },
    ],
  } as unknown as Product;
  const item: ComboItem = { productId: "pomfret", label: "Pomfret (200up)", quantity: 1 };

  const variant = resolveComboIncludedVariant(
    "1kgPomfret & 1kgPrawns",
    item,
    product,
  );

  assert.equal(variant?.label, "1 kg");
  assert.equal(variant?.pieces, "4-5");
  assert.equal(variant?.serves, "4");
});

test("does not invent metadata when a multi-option combo size is unknown", () => {
  const product = {
    id: "portion-product",
    name: "Portion product",
    unit: "per pack",
    price: 90,
    weightVariants: [
      { label: "Small", weightKg: 0.3, price: 90 },
      { label: "Large", weightKg: 0.8, price: 180 },
    ],
  } as unknown as Product;
  const item: ComboItem = {
    productId: "portion-product",
    label: "Portion product",
    quantity: 1,
  };

  assert.equal(
    resolveComboIncludedVariant("Special combo", item, product),
    undefined,
  );
});
