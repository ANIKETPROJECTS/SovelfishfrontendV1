import assert from "node:assert/strict";
import { test } from "node:test";
import { sortAvailableProductsFirst } from "./sortAvailableProductsFirst.ts";

test("moves unavailable products after orderable products and preserves group order", () => {
  const products = [
    { id: "sold-out-first", status: "unavailable" },
    { id: "limited", status: "limited" },
    { id: "available", status: "available" },
    { id: "sold-out-second", status: "unavailable" },
    { id: "unknown" },
  ];

  assert.deepEqual(
    sortAvailableProductsFirst(products).map((product) => product.id),
    ["limited", "available", "unknown", "sold-out-first", "sold-out-second"],
  );
});

test("does not mutate the original product list", () => {
  const products = [
    { id: "sold-out", status: "unavailable" },
    { id: "available", status: "available" },
  ];

  sortAvailableProductsFirst(products);

  assert.deepEqual(products.map((product) => product.id), ["sold-out", "available"]);
});
