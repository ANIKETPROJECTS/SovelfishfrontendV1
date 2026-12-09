import assert from "node:assert/strict";
import test from "node:test";
import { insertOrderRequestSchema } from "../shared/schema";
import { resolveOfferBulkOrderItems } from "./offerBulk";

const section = {
  _id: "section-1",
  title: "Weekend Bulk Offers",
  type: "offer_bulk",
  isActive: true,
};
const offer = {
  _id: "offer-1",
  name: "Family seafood deal",
  sectionId: "section-1",
  sortOrder: 1,
  isActive: true,
  items: [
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

test("separate bulk offer uses its own override and snapshots cutting fee", () => {
  const result = resolveOfferBulkOrderItems(
    [{
      productId: "p-paid",
      quantity: 1,
      price: 285,
      offerId: "offer-1",
      offerSectionId: "section-1",
      offerCatalogPrice: 350,
      offerCuttingOptionId: "clean",
    }],
    [section],
    [offer],
    products,
  );

  assert.equal(result.error, undefined);
  assert.equal(result.items?.[0].offerId, "offer-1");
  assert.equal(result.items?.[0].offerName, "Family seafood deal");
  assert.equal(result.items?.[0].offerEffectivePrice, 275);
  assert.deepEqual(result.items?.[0].offerCuttingOption, {
    id: "clean",
    name: "Clean",
    price: 10,
  });
  assert.equal(result.items?.[0].price, 285);
});

test("free products retain cutting fees and require a paid product from the same offer", () => {
  const result = resolveOfferBulkOrderItems(
    [
      {
        productId: "p-paid",
        quantity: 1,
        offerId: "offer-1",
        offerSectionId: "section-1",
        offerCatalogPrice: 350,
      },
      {
        productId: "p-free",
        quantity: 1,
        offerId: "offer-1",
        offerSectionId: "section-1",
        offerCatalogPrice: 500,
        offerCuttingOptionId: "special",
      },
    ],
    [section],
    [offer],
    products,
  );

  assert.equal(result.error, undefined);
  assert.equal(result.items?.[1].offerEffectivePrice, 0);
  assert.equal(result.items?.[1].offerIsFree, true);
  assert.equal(result.items?.[1].price, 25);

  const otherOffer = { ...offer, _id: "offer-2", name: "Other deal" };
  const sameSectionButDifferentOffer = resolveOfferBulkOrderItems(
    [
      {
        productId: "p-paid",
        quantity: 1,
        offerId: "offer-1",
        offerSectionId: "section-1",
        offerCatalogPrice: 350,
      },
      {
        productId: "p-free",
        quantity: 1,
        offerId: "offer-2",
        offerSectionId: "section-1",
        offerCatalogPrice: 500,
      },
    ],
    [section],
    [offer, { ...otherOffer, items: [offer.items[1]] }],
    products,
  );
  assert.match(sameSectionButDifferentOffer.error ?? "", /same Offer\|Bulk offer/i);
});

test("free-only, repeated free quantities, and unconfigured cutting choices are rejected", () => {
  const freeOnly = resolveOfferBulkOrderItems(
    [{
      productId: "p-free",
      quantity: 1,
      offerId: "offer-1",
      offerSectionId: "section-1",
      offerCatalogPrice: 500,
    }],
    [section],
    [offer],
    products,
  );
  assert.match(freeOnly.error ?? "", /paid product/i);

  const repeatedFree = resolveOfferBulkOrderItems(
    [{
      productId: "p-free",
      quantity: 2,
      offerId: "offer-1",
      offerSectionId: "section-1",
      offerCatalogPrice: 500,
    }],
    [section],
    [offer],
    products,
  );
  assert.match(repeatedFree.error ?? "", /only one free/i);

  const duplicateFreeLines = resolveOfferBulkOrderItems(
    [
      {
        productId: "p-paid",
        quantity: 1,
        offerId: "offer-1",
        offerSectionId: "section-1",
        offerCatalogPrice: 350,
      },
      {
        productId: "p-free",
        quantity: 1,
        offerId: "offer-1",
        offerSectionId: "section-1",
        offerCatalogPrice: 500,
      },
      {
        productId: "p-free",
        quantity: 1,
        offerId: "offer-1",
        offerSectionId: "section-1",
        offerCatalogPrice: 500,
        offerCuttingOptionId: "special",
      },
    ],
    [section],
    [offer],
    products,
  );
  assert.match(duplicateFreeLines.error ?? "", /one free unit/i);

  const invalidCutting = resolveOfferBulkOrderItems(
    [{
      productId: "p-paid",
      quantity: 1,
      offerId: "offer-1",
      offerSectionId: "section-1",
      offerCatalogPrice: 350,
      offerCuttingOptionId: "not-configured",
    }],
    [section],
    [offer],
    products,
  );
  assert.match(invalidCutting.error ?? "", /cutting option/i);
});

test("inactive and missing offers are rejected; regular items remain unchanged", () => {
  const inactiveOffer = resolveOfferBulkOrderItems(
    [{
      productId: "p-paid",
      quantity: 1,
      offerId: "offer-1",
      offerSectionId: "section-1",
    }],
    [section],
    [{ ...offer, isActive: false }],
    products,
  );
  assert.match(inactiveOffer.error ?? "", /no longer available/i);

  const staleOffer = resolveOfferBulkOrderItems(
    [{
      productId: "p-paid",
      quantity: 1,
      offerId: "missing",
      offerSectionId: "section-1",
    }],
    [section],
    [],
    products,
  );
  assert.match(staleOffer.error ?? "", /no longer available/i);

  const regularItem = { productId: "p-paid", quantity: 1, price: 350 };
  const result = resolveOfferBulkOrderItems([regularItem], [], [], products);
  assert.deepEqual(result.items, [regularItem]);
});

test("FTW order item schema preserves offer and price snapshots", () => {
  const parsed = insertOrderRequestSchema.shape.items.element.parse({
    productId: "p-paid",
    quantity: 1,
    name: "Prawns",
    price: 285,
    basePrice: 285,
    offerId: "offer-1",
    offerName: "Family seafood deal",
    offerSectionId: "section-1",
    offerSectionTitle: "Weekend Bulk Offers",
    offerCatalogPrice: 350,
    offerEffectivePrice: 275,
    offerIsFree: false,
    offerCuttingOptionId: "clean",
    offerCuttingOption: { id: "clean", name: "Clean", price: 10 },
  });

  assert.equal(parsed.offerId, "offer-1");
  assert.equal(parsed.offerName, "Family seafood deal");
  assert.equal(parsed.offerEffectivePrice, 275);
  assert.deepEqual(parsed.offerCuttingOption, { id: "clean", name: "Clean", price: 10 });
});
