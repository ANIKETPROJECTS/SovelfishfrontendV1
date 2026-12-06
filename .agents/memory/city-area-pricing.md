---
name: City-area delivery pricing
description: Source of truth for how active subhub areas affect catalog prices and checkout totals.
---

Use only active entries from the selected subhub's `city_areas` collection. Keep product and combo catalog prices identical across delivery areas. Apply the selected area's configured charge once per delivery order as an order-level delivery fee, not as an item-price adjustment. Every delivery address requires a six-digit numeric pincode, but never use it to determine serviceability or the fee. Any instant-slot surcharge remains separate.

**Why:** The user requested that changing a customer's area/city update only the delivery fee, not product prices; they chose a flat fee once per order. Pincodes are required on addresses but do not determine serviceability or fees.

**How to apply:** Recalculate the order-level delivery fee from the active subhub configuration before COD or payment initiation. Keep item prices and coupon-eligible subtotal area-independent, show the fee separately in checkout and order records, and keep any instant-slot surcharge separate.
