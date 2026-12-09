---
name: Separate Bulk offers
description: Offer|Bulk sections group separate offer records; offer item prices and restrictions stay scoped to one offer.
---

An `offer_bulk` section is only a homepage grouping. Each Bulk offer is a separate record in the selected hub's `bulkOffers` collection and references its section through `sectionId`. Render one storefront card per offer using the existing product-card format for a single-product offer and the existing combo-card format for a multi-product offer. On the detail page, list every product in the offer with its configured price or Free status, and name the paid item(s) that satisfy a free item's condition. A separate offer record gets its own card. Resolve every offered product against the hub catalog. Keep item and weight-option overrides, free flags, and custom cutting options scoped to the offer; never mutate catalog prices, variants, or standard cutting methods. Offer weight choices are independent from catalog variants, and selected choices must remain distinct cart/order lines with an immutable ID, weight, effective price, Pieces, and Serves snapshot. A free item can be checked out only with a paid product from that same offer. Add free products only after the customer explicitly selects them; preserve normal product quantity semantics and never multiply free quantity automatically from paid-item quantity.

**Why:** The user clarified that Bulk offers should use the same familiar card formats as normal products and combos, while offer-specific relationships and terms belong on the detail page.

**How to apply:** Read offers server-side from the selected hub, join products from the existing catalog, and recalculate their settings during checkout. Do not read or write embedded `offerItems` on section records.
