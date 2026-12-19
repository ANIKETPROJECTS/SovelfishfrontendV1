import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveProductImageUrl } from "./productImageUrl.ts";

test("maps a storefront-relative VPS product image path to the public image URL", () => {
  assert.equal(
    resolveProductImageUrl("/images/freshstock/productimages/1796701489129-u5dryn.webp"),
    "https://freshstockxchange.com/Images/freshstock/productimages/1796701489129-u5dryn.webp",
  );
});

test("maps an absolute VPS filesystem path to the public image URL", () => {
  assert.equal(
    resolveProductImageUrl(
      "/var/www/SovelfishadminV1/Images/freshstock/productimages/1796701489129-u5dryn.webp",
    ),
    "https://freshstockxchange.com/Images/freshstock/productimages/1796701489129-u5dryn.webp",
  );
});

test("maps add-on image paths to the public admin image origin", () => {
  assert.equal(
    resolveProductImageUrl("/images/freshstock/addon-products/1797706163921-v1n5b8.webp"),
    "https://admin.freshstockxchange.com/images/freshstock/addon-products/1797706163921-v1n5b8.webp",
  );
});

test("preserves unrelated remote image URLs", () => {
  assert.equal(
    resolveProductImageUrl("https://cdn.example.com/images/freshstock/productimages/fish.webp"),
    "https://cdn.example.com/images/freshstock/productimages/fish.webp",
  );
});

test("rejects attempts to traverse outside the product-image folder", () => {
  assert.equal(
    resolveProductImageUrl("/images/freshstock/productimages/../secret.webp"),
    null,
  );
});
