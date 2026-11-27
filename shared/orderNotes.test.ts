import assert from "node:assert/strict";
import test from "node:test";
import { insertOrderRequestSchema, ORDER_NOTE_MAX_LENGTH } from "./schema";

const minimumOrder = {
  customerName: "A customer",
  phone: "9000000000",
  deliveryArea: "Airoli",
  address: "Test address",
  items: [{ productId: "product-1", quantity: 1, name: "Fresh fish", price: 200 }],
};

test("order notes are optional and preserved when supplied", () => {
  const withoutNote = insertOrderRequestSchema.parse(minimumOrder);
  assert.equal(withoutNote.notes, undefined);

  const withNote = insertOrderRequestSchema.parse({
    ...minimumOrder,
    notes: "  Pack the items separately.  ",
  });
  assert.equal(withNote.notes, "Pack the items separately.");
});

test("order notes are limited to the shared maximum length", () => {
  assert.equal(
    insertOrderRequestSchema.parse({
      ...minimumOrder,
      notes: "x".repeat(ORDER_NOTE_MAX_LENGTH),
    }).notes?.length,
    ORDER_NOTE_MAX_LENGTH,
  );

  assert.throws(() => insertOrderRequestSchema.parse({
    ...minimumOrder,
    notes: "x".repeat(ORDER_NOTE_MAX_LENGTH + 1),
  }));
});
