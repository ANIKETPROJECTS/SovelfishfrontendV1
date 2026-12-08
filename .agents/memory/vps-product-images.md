---
name: VPS product image paths
description: Some catalog image references point to product files stored on the VPS.
---

Some product image location values refer to files stored on the VPS at `/var/www/SovelfishadminV1/Images/freshstock/productimages`. The Sea Crab product is already configured to use an image from this folder. These are filesystem locations, not browser URLs; expose them through the public `/Images/freshstock/productimages/...` route on `freshstockxchange.com`. Do not assume every product image is stored in the Replit project.

**Why:** The user asked that this VPS image location be kept in mind and corrected that Replit must not treat the VPS path as a project-root asset.

**How to apply:** Map filesystem paths or relative `/images/freshstock/productimages/...` values to the public VPS route, and serve that route from this directory. Preserve existing references instead of replacing them with Replit-local paths.
