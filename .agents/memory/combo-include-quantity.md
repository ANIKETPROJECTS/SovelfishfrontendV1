---
name: Combo included-item quantities
description: Compatibility rule for combo records that omit included product quantities.
---

Combo records may omit `includes[].quantity`; treat a missing quantity as one in storefront cart items and checkout parsing.

**Why:** Existing hub combo data stores product IDs and labels without always storing quantities, and the order schema otherwise rejects those combos.

**How to apply:** Default missing or invalid included quantities to one at both the storefront-cart boundary and the order-request schema. Keep explicit positive quantities unchanged.
