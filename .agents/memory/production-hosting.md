---
name: Production hosting
description: Where the live Fresh Stock Xchange storefront is hosted and what that means for shipping code changes.
---

The user identified `freshstockxchange.com` as the current storefront URL. The live storefront is hosted on the user's VPS, not by a Replit deployment.

Use `https://freshstockxchange.com` for every public storefront URL, canonical URL, social preview, structured-data URL, and sitemap. Do not expose the previous `fishtokri.com` domain in customer-facing website metadata.

**Why:** Replit has no deployment or access to the VPS database for this production site, so workspace changes alone cannot change the live storefront or repair its live order records.

**How to apply:** Keep the public site hostname consistent across every page and crawler-facing file. Do not suggest Replit publishing as a way to update `freshstockxchange.com`; deploy through the user's existing VPS process and verify payment recovery against the VPS-connected database.
