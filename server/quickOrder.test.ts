import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "crypto";
import {
  buildQuickOrderOptionKey,
  parseQuickOrderOptionKey,
  quickOrderCheckoutRequestSchema,
  verifyQuickOrderRazorpaySignature,
} from "./quickOrder";

const PRODUCT_ID = "65f000000000000000000001";

test("quick-order option keys round-trip standard products and variants", () => {
  assert.deepEqual(parseQuickOrderOptionKey(
    buildQuickOrderOptionKey(PRODUCT_ID, "standard"),
  ), { productId: PRODUCT_ID, kind: "standard" });

  assert.deepEqual(parseQuickOrderOptionKey(
    buildQuickOrderOptionKey(PRODUCT_ID, "fish", "65f000000000000000000002"),
  ), {
    productId: PRODUCT_ID,
    kind: "fish",
    variantId: "65f000000000000000000002",
  });

  assert.deepEqual(parseQuickOrderOptionKey(
    buildQuickOrderOptionKey(PRODUCT_ID, "bulk", "index:2"),
  ), {
    productId: PRODUCT_ID,
    kind: "bulk",
    variantId: "index:2",
  });
  assert.equal(parseQuickOrderOptionKey("not-a-product-id"), null);
});

test("quick-order checkout schema accepts only trusted selections and detailed address fields", () => {
  const base = {
    customer: {
      name: "Guest",
      phone: "9876543210",
      email: "",
      address: "10 Sample Road, Thane",
      cityArea: "Airoli",
      deliveryAddressDetail: {
        name: "Guest",
        phone: "9876543210",
        building: "Flat 302",
        street: "Sample Road",
        area: "Airoli",
        cityArea: "Airoli",
        city: "Airoli",
        pincode: "400708",
        type: "house",
        label: "Home",
        instructions: "",
        latitude: 19.2183,
        longitude: 72.9781,
      },
    },
    items: [{ optionKey: PRODUCT_ID, quantity: 2, cuttingMethods: ["Cleaned"] }],
  };
  assert.equal(quickOrderCheckoutRequestSchema.safeParse(base).success, true);
  assert.equal(quickOrderCheckoutRequestSchema.safeParse({
    ...base,
    customer: {
      ...base.customer,
      deliveryAddressDetail: {
        ...base.customer.deliveryAddressDetail,
        id: "saved-address-id-must-not-be-submitted",
      },
    },
  }).success, false);
  assert.equal(quickOrderCheckoutRequestSchema.safeParse({
    ...base,
    customer: {
      ...base.customer,
      deliveryAddressDetail: {
        ...base.customer.deliveryAddressDetail,
        _id: null,
      },
    },
  }).success, false);
  assert.equal(quickOrderCheckoutRequestSchema.safeParse({
    ...base,
    subHubId: PRODUCT_ID,
  }).success, false);
  assert.equal(quickOrderCheckoutRequestSchema.safeParse({
    ...base,
    items: [{ optionKey: PRODUCT_ID, quantity: 2, price: 1 }],
  }).success, false);
  assert.equal(quickOrderCheckoutRequestSchema.safeParse({
    ...base,
    items: [{ optionKey: PRODUCT_ID, quantity: 2, cuttingMethods: ["Cleaned", "Whole"] }],
  }).success, false);
  assert.equal(quickOrderCheckoutRequestSchema.safeParse({
    ...base,
    customer: {
      ...base.customer,
      deliveryAddressDetail: {
        ...base.customer.deliveryAddressDetail,
        latitude: 91,
      },
    },
  }).success, false);
  assert.equal(quickOrderCheckoutRequestSchema.safeParse({
    ...base,
    items: [
      { optionKey: PRODUCT_ID, quantity: 1 },
      { optionKey: PRODUCT_ID, quantity: 1 },
    ],
  }).success, false);
});

test("quick-order signature verification uses Razorpay's order/payment HMAC", () => {
  const secret = "local-test-secret-only";
  const orderId = "order_test";
  const paymentId = "pay_test";
  const signature = createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  assert.equal(verifyQuickOrderRazorpaySignature(orderId, paymentId, signature, secret), true);
  assert.equal(verifyQuickOrderRazorpaySignature(orderId, paymentId, signature, "wrong"), false);
  assert.equal(verifyQuickOrderRazorpaySignature(orderId, "pay_other", signature, secret), false);
});
