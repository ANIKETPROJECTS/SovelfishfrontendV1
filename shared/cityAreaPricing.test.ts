import assert from "node:assert/strict";
import test from "node:test";
import {
  findCityAreaOption,
  getCityAreaDeliveryCharge,
  priceItemsForCityArea,
  sumPricedItems,
} from "./cityAreaPricing";

const options = [
  { id: "a", name: "Airoli", charge: 0 },
  { id: "b", name: "Ghansoli", charge: 100 },
];

test("matches a configured area without accepting arbitrary names", () => {
  assert.equal(findCityAreaOption(options, "  GHANSOLI ")?.name, "Ghansoli");
  assert.equal(findCityAreaOption(options, "Unknown"), null);
  assert.equal(findCityAreaOption(options, ""), null);
});

test("keeps item prices fixed and separates one area delivery fee per order", () => {
  const ghansoli = findCityAreaOption(options, "Ghansoli")!;
  const priced = priceItemsForCityArea([
    { productId: "p1", price: 200, quantity: 2 },
    { productId: "p2", price: 75, quantity: 1 },
  ], ghansoli);
  assert.equal(priced[0].basePrice, 200);
  assert.equal(priced[0].price, 200);
  assert.equal(priced[0].cityAreaCharge, 0);
  assert.equal(sumPricedItems(priced), 475);
  assert.equal(getCityAreaDeliveryCharge(ghansoli), 100);

  const airoli = findCityAreaOption(options, "Airoli")!;
  assert.equal(getCityAreaDeliveryCharge(airoli), 0);
});

test("includes each add-on's independent quantity in the subtotal", () => {
  assert.equal(sumPricedItems([
    {
      productId: "fish",
      price: 400,
      quantity: 2,
      addOns: [{ price: 30, quantity: 3 }],
    },
  ]), 890);
});

test("checkout payable amount includes add-ons before delivery, discount, and wallet", () => {
  const items = priceItemsForCityArea([{
    productId: "rawas",
    price: 1190,
    quantity: 1,
    addOns: [{ price: 225, quantity: 1 }],
  }], findCityAreaOption(options, "Ghansoli")!);
  const subtotal = sumPricedItems(items);
  const total = subtotal + 50 + getCityAreaDeliveryCharge(options[1]) - 100;
  const walletUsed = 1000;

  assert.equal(subtotal, 1415);
  assert.equal(total, 1465);
  assert.equal(Math.round((total - walletUsed) * 100), 46500);
});

test("rejects invalid prices instead of silently applying a zero charge", () => {
  assert.throws(() => priceItemsForCityArea([
    { productId: "p1", price: null, quantity: 1 },
  ], options[0]));
  assert.throws(() => getCityAreaDeliveryCharge({ name: "Invalid", charge: Number.NaN }));
});
