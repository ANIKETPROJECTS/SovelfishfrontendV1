---
name: Separate Bulk offers
description: Offer|Bulk sections group separate offer records; offer item prices and restrictions stay scoped to one offer.
---

An `offer_bulk` section is only a homepage grouping. Each Bulk offer is a separate record in the selected hub's `bulkOffers` collection and references its section through `sectionId`. Render exactly one outer storefront card per offer, with every product in that offer shown inside the same card; a separate offer record gets its own card. Resolve every offered product against the hub catalog. Keep item and weight-option overrides, free flags, and custom cutting options scoped to the offer; never mutate catalog prices, variants, or standard cutting methods. Offer weight choices are independent from catalog variants, and selected choices must remain distinct cart/order lines with an immutable ID, weight, effective price, Pieces, and Serves snapshot. A free item can be checked out only with a paid product from that same offer. Add free products only after the customer explicitly selects them; preserve normal product quantity semantics and never multiply free quantity automatically from paid-item quantity.

**Why:** The user-provided storefront contract defines separate Bulk records, one-card-per-offer presentation, offer-only weight choices, offer-scoped pricing, same-offer free-item eligibility, custom cutting fees, and FTW order snapshots.

**How to apply:** Read offers server-side from the selected hub, join products from the existing catalog, and recalculate their settings during checkout. Do not read or write embedded `offerItems` on section records.
