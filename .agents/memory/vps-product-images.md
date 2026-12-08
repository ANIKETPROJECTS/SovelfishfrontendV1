---
name: VPS product image paths
description: Some catalog image references point to product files stored on the VPS.
---

Some product image location values refer to files stored on the VPS at `/var/www/SovelfishadminV1/Images/freshstock/productimages`. The Sea Crab product is already configured to use an image from this folder. Do not assume every product image is stored in the Replit project.

**Why:** The user asked that this VPS image location be kept in mind for future product-image work.

**How to apply:** When changing product-image handling, preserve existing VPS file references and account for this directory instead of replacing them with Replit-local paths.
