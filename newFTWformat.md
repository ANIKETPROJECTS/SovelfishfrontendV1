# Fresh Stock Xchange MongoDB Order Format

## Database and collection

- Database: `orders`
- Mongoose model: `Order`
- MongoDB collection: `orders`
- A customer-created order is first saved in this collection. UPI checkouts may initially be saved with `paymentStatus: "pending"` and then updated in place after payment confirmation.

## Customer order note

The optional customer-entered note is saved as a **top-level** field:

```js
{
  notes: "Please pack the items separately."
}
```

- Read the note at `order.notes`.
- The note is plain text, trimmed before saving, and limited to 500 characters.
- When no note is entered, the field is stored as `null` (older documents may contain an empty string or have no field).
- Saved-address instructions are separate: read `order.deliveryAddressDetail.instructions`. They are not the customer's order note.

## Optional voice note

A customer can attach one voice recording of up to 60 seconds. MongoDB stores a reference, not the audio bytes:

```js
{
  voiceNoteId: "f0bafba2-14ef-4f31-a73e-9bba716b0c98"
}
```

- Read the attachment reference at `order.voiceNoteId`; it is `null` or absent when no recording was added.
- The audio file is stored on the application server under `uploads/order-voice-notes/` using the UUID and its audio extension. The maximum accepted upload is 4 MB.
- Authorized Admin orders can play it from `/api/order-voice-notes/{voiceNoteId}`. The endpoint is staff-authenticated and only serves IDs referenced by an order.
- Unattached recordings are removed after 24 hours. Once attached to an order, the recording is retained with the order.
- Keep `uploads/order-voice-notes/` on durable storage and include it in the production backup plan; it is intentionally excluded from Git and deployment bundles.

## Document shape

The following is a representative customer-created order. Values are examples; optional fields can be `null`, empty, or absent depending on the checkout and payment path.

```js
{
  _id: ObjectId("..."),
  orderId: "FTW20261127001",

  customerId: "customer-id-or-null",
  customerName: "Customer Name",
  phone: "9000000000",
  email: null,

  items: [
    {
      productId: "product-id",
      name: "Fresh fish",
      quantity: 1,
      price: 500,
      basePrice: 500,
      unit: "kg",
      imageUrl: "/uploads/fish.jpg",
      cuttingMethods: ["Cleaned and slices"]
    }
  ],
  subtotal: 500,
  discount: 0,
  slotCharge: 0,
  deliveryCharge: null,
  total: 500,

  deliveryType: "delivery",
  address: "Building, street, area, pincode",
  deliveryArea: "Airoli",
  cityArea: "Airoli",
  cityAreaCharge: 0,
  deliveryAddressDetail: {
    name: "Customer Name",
    phone: "9000000000",
    building: "Building / floor",
    street: "Street",
    area: "Area",
    cityArea: "Airoli",
    city: "Airoli",
    pincode: "400708",
    type: "house",
    label: "Home",
    instructions: "Call on arrival",
    latitude: 19.16,
    longitude: 72.99,
    _id: "saved-address-id"
  },
  pickupLocation: "",
  notes: "Please pack the items separately.",
  voiceNoteId: "f0bafba2-14ef-4f31-a73e-9bba716b0c98",

  status: "pending",
  source: "online",
  orderType: "normal",
  scheduleType: "standard",
  deliveryDate: "2026-11-27",
  nextDayOrder: false,
  timeslotId: null,
  timeslotLabel: null,
  timeslotStart: null,
  timeslotEnd: null,

  coupons: [],
  couponIds: [],
  couponCodes: [],
  paymentStatus: "unpaid",
  payments: [{ mode: "cash", amount: 500, reference: "", paidAt: "..." }],
  paidAmount: 0,
  dueAmount: 500,
  paymentMode: "cash",
  upiVariant: null,
  razorpayOrderId: null,
  phonepeOrderId: null,
  pendingPaymentExpiresAt: null,

  inventoryDeducted: false,
  inventoryReviewRequired: false,
  createdAt: ISODate("..."),
  updatedAt: ISODate("...")
}
```

## Admin panel integration

For a customer text note, read the root-level `notes` field. For an attached voice recording, read the root-level `voiceNoteId` and use the authenticated audio endpoint. Do not confuse `notes` with `deliveryAddressDetail.instructions`; those are separate fields. Both note types are retained on provisional UPI orders when payment recovery is needed.
