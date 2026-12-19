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

test("voice note attachment is optional and accepts only a UUID reference", () => {
  const voiceNoteId = "f0bafba2-14ef-4f31-a73e-9bba716b0c98";
  assert.equal(insertOrderRequestSchema.parse(minimumOrder).voiceNoteId, undefined);
  assert.equal(
    insertOrderRequestSchema.parse({ ...minimumOrder, voiceNoteId }).voiceNoteId,
    voiceNoteId,
  );
  assert.throws(() => insertOrderRequestSchema.parse({
    ...minimumOrder,
    voiceNoteId: "../../private-audio",
  }));
});

test("checkout accepts add-on IDs and quantities without trusting browser prices", () => {
  const parsed = insertOrderRequestSchema.parse({
    ...minimumOrder,
    items: [{
      ...minimumOrder.items[0],
      addOns: [{
        addOnProductId: "curry-mix-1",
        isAddOn: true,
        name: "Ready-to-Cook Fish Curry Mix",
        price: 225,
        quantity: 2,
        unit: "250g pack",
        weight: "250g pack",
        imageUrl: "",
      }],
    }],
  });
  assert.deepEqual(parsed.items[0].addOns, [
    {
      addOnProductId: "curry-mix-1",
      isAddOn: true,
      name: "Ready-to-Cook Fish Curry Mix",
      price: 225,
      quantity: 2,
      unit: "250g pack",
      weight: "250g pack",
      imageUrl: "",
    },
  ]);
});
