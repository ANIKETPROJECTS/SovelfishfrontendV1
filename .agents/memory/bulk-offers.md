---
name: Separate Bulk offers
description: Offer|Bulk sections group separate offer records; offer item prices and restrictions stay scoped to one offer.
---

An `offer_bulk` section is only a homepage grouping. Each Bulk offer is a separate record in the selected hub's `bulkOffers` collection and references its section through `sectionId`. Resolve every offered product against the hub catalog. Keep overrides, free flags, and custom cutting options scoped to the offer; never mutate catalog prices or standard cutting methods. Cart and order lines must carry both offer and section references plus an immutable effective-price/free/cutting snapshot. A free item can be checked out only with a paid product from that same offer, and only one free unit may be selected.

**Why:** The user-provided storefront contract defines separate Bulk offer records and requires offer-scoped pricing, free-item eligibility, custom cutting fees, and FTW order snapshots.

**How to apply:** Read offers server-side from the selected hub, join products from the existing catalog, and recalculate their settings during checkout. Do not read or write embedded `offerItems` on section records.
