import assert from "node:assert/strict";
import test from "node:test";
import { resolveOfferBulkOrderItems } from "./offerBulk";

const section = {
  _id: "offer-1",
  title: "Weekend Offer",
  type: "offer_bulk",
  isActive: true,
  offerItems: [
    {
      productId: "p-paid",
      priceOverride: 275,
      isFree: false,
      cuttingOptions: [{ id: "clean", name: "Clean", price: 10 }],
    },
    {
      productId: "p-free",
      priceOverride: null,
      isFree: true,
      cuttingOptions: [{ id: "special", name: "Special cut", price: 25 }],
    },
  ],
};
const products = [
  { _id: "p-paid", name: "Prawns", price: 350 },
  { _id: "p-free", name: "Pomfret", price: 500 },
];

test("Offer|Bulk uses its own override and snapshots its cutting fee", () => {
  const result = resolveOfferBulkOrderItems(
    [{
      productId: "p-paid",
      quantity: 1,
      price: 285,
      offerSectionId: "offer-1",
      offerCatalogPrice: 350,
      offerCuttingOptionId: "clean",
    }],
    [section],
    products,
  );

  assert.equal(result.error, undefined);
  assert.equal(result.items?.[0].offerEffectivePrice, 275);
  assert.deepEqual(result.items?.[0].offerCuttingOption, {
    id: "clean",
    name: "Clean",
    price: 10,
  });
  assert.equal(result.items?.[0].price, 285);
});

test("Free products retain a custom cutting fee and need a paid item in that section", () => {
  const result = resolveOfferBulkOrderItems(
    [
      {
        productId: "p-paid",
        quantity: 1,
        offerSectionId: "offer-1",
        offerCatalogPrice: 350,
      },
      {
        productId: "p-free",
        quantity: 1,
        offerSectionId: "offer-1",
        offerCatalogPrice: 500,
        offerCuttingOptionId: "special",
      },
    ],
    [section],
    products,
  );

  assert.equal(result.error, undefined);
  assert.equal(result.items?.[1].offerEffectivePrice, 0);
  assert.equal(result.items?.[1].offerIsFree, true);
  assert.equal(result.items?.[1].price, 25);
});

test("Free-only purchases and unconfigured cutting choices are rejected", () => {
  const freeOnly = resolveOfferBulkOrderItems(
    [{
      productId: "p-free",
      quantity: 1,
      offerSectionId: "offer-1",
      offerCatalogPrice: 500,
    }],
    [section],
    products,
  );
  assert.match(freeOnly.error ?? "", /paid product/i);

  const invalidCutting = resolveOfferBulkOrderItems(
    [{
      productId: "p-paid",
      quantity: 1,
      offerSectionId: "offer-1",
      offerCatalogPrice: 350,
      offerCuttingOptionId: "not-configured",
    }],
    [section],
    products,
  );
  assert.match(invalidCutting.error ?? "", /cutting option/i);
});

test("Regular items pass through without being changed", () => {
  const regularItem = { productId: "p-paid", quantity: 1, price: 350 };
  const result = resolveOfferBulkOrderItems([regularItem], [], products);
  assert.deepEqual(result.items, [regularItem]);
});
