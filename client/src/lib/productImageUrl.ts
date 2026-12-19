const VPS_PRODUCT_IMAGE_ORIGIN = "https://freshstockxchange.com";
const VPS_PRODUCT_IMAGE_PATH = /(?:^|\/)images\/freshstock\/productimages\/(.+)$/i;
const VPS_ADD_ON_IMAGE_ORIGIN = "https://admin.freshstockxchange.com";
const VPS_ADD_ON_IMAGE_PATH = /(?:^|\/)images\/freshstock\/addon-products\/(.+)$/i;

export function resolveProductImageUrl(
  imageUrl: string | null | undefined,
): string | null {
  const rawValue = imageUrl?.trim();
  if (!rawValue) return null;

  let normalized = rawValue.replace(/\\/g, "/");
  if (/^https?:\/\//i.test(normalized)) {
    try {
      const parsedUrl = new URL(normalized);
      const isStorefrontHost = [
        "freshstockxchange.com",
        "www.freshstockxchange.com",
      ].includes(parsedUrl.hostname.toLowerCase());
      if (!isStorefrontHost) return rawValue;
      normalized = `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`;
    } catch {
      return rawValue;
    }
  }

  const queryIndex = normalized.search(/[?#]/);
  const pathname = queryIndex >= 0 ? normalized.slice(0, queryIndex) : normalized;
  const suffix = queryIndex >= 0 ? normalized.slice(queryIndex) : "";
  const productImageMatch = pathname.match(VPS_PRODUCT_IMAGE_PATH);
  const addOnImageMatch = pathname.match(VPS_ADD_ON_IMAGE_PATH);
  const match = productImageMatch ?? addOnImageMatch;
  if (!match) return rawValue;

  const segments = match[1].split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) return null;

  const encodedPath = segments
    .map((segment) => {
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join("/");

  if (addOnImageMatch) {
    return `${VPS_ADD_ON_IMAGE_ORIGIN}/images/freshstock/addon-products/${encodedPath}${suffix}`;
  }

  return `${VPS_PRODUCT_IMAGE_ORIGIN}/Images/freshstock/productimages/${encodedPath}${suffix}`;
}
