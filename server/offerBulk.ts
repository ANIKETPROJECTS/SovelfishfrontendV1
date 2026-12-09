type OfferCuttingOption = {
  id: string;
  name: string;
  price: number;
};

type OfferBulkSection = {
  _id?: unknown;
  id?: unknown;
  title?: unknown;
  type?: unknown;
  isActive?: unknown;
  offerItems?: unknown;
};

type OfferBulkProduct = {
  _id?: unknown;
  id?: unknown;
  name?: unknown;
  price?: unknown;
  fishPricePerKg?: unknown;
  fishInventoryMode?: unknown;
  wholeFishInventory?: unknown;
  isArchived?: unknown;
};

const OFFER_ITEM_FIELDS = [
  "offerSectionTitle",
  "offerCatalogPrice",
  "offerEffectivePrice",
  "offerIsFree",
  "offerCuttingOptionId",
  "offerCuttingOption",
] as const;

function idOf(value: unknown): string {
  return String(value ?? "").trim();
}

function configuredCuttingOptions(value: unknown): OfferCuttingOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const option = raw as Record<string, unknown>;
    const id = idOf(option.id);
    const name = typeof option.name === "string" ? option.name.trim() : "";
    const price = Number(option.price);
    if (!id || !name || !Number.isFinite(price) || price < 0) return [];
    return [{ id, name, price }];
  });
}

function isOfferLine(item: Record<string, any>): boolean {
  return item.offerSectionId != null && idOf(item.offerSectionId) !== "";
}

function hasOfferData(item: Record<string, any>): boolean {
  return isOfferLine(item) || OFFER_ITEM_FIELDS.some((field) => item[field] !== undefined);
}

/**
 * Resolves section-specific prices and cutting choices from the current menu.
 * This is intentionally separate from product catalog data: the offer never
 * mutates the product's normal price or cutting methods.
 */
export function resolveOfferBulkOrderItems(
  rawItems: readonly Record<string, any>[],
  sections: readonly OfferBulkSection[],
  products: readonly OfferBulkProduct[],
): { items?: Record<string, any>[]; error?: string } {
  const items = rawItems.map((item) => ({ ...item }));
  const offerLinesExist = items.some(hasOfferData);
  if (!offerLinesExist) return { items };

  if (items.some((item) => hasOfferData(item) && !isOfferLine(item))) {
    return { error: "Offer pricing is missing its section reference. Please refresh the cart." };
  }

  const sectionsById = new Map(
    sections
      .filter((section) => section.type === "offer_bulk" && section.isActive !== false)
      .map((section) => [idOf(section._id ?? section.id), section]),
  );
  const productsById = new Map(products.map((product) => [idOf(product._id ?? product.id), product]));
  const resolved: Record<string, any>[] = [];

  for (const item of items) {
    if (!isOfferLine(item)) {
      resolved.push(item);
      continue;
    }

    const sectionId = idOf(item.offerSectionId);
    const section = sectionsById.get(sectionId);
    const productId = idOf(item.productId);
    const product = productsById.get(productId);
    if (!section || !product || product.isArchived === true) {
      return { error: "An Offer|Bulk item is no longer available. Please refresh your cart." };
    }

    const configuredItems = Array.isArray(section.offerItems) ? section.offerItems : [];
    const entry = configuredItems.find((rawEntry) =>
      rawEntry && typeof rawEntry === "object" &&
      idOf((rawEntry as Record<string, unknown>).productId) === productId,
    ) as Record<string, unknown> | undefined;
    if (!entry) {
      return { error: "An Offer|Bulk item is no longer included. Please refresh your cart." };
    }

    const rawOverride = entry.priceOverride;
    const priceOverride = rawOverride == null ? null : Number(rawOverride);
    if (priceOverride != null && (!Number.isFinite(priceOverride) || priceOverride < 0)) {
      return { error: "An Offer|Bulk item has an invalid configured price." };
    }

    const isFree = entry.isFree === true;
    const weightedChoice = item.weightKgPerUnit != null || Boolean(item.fishBatchId);
    const fishProduct = ["whole_fish", "bulk_portions"].includes(
      String(product.fishInventoryMode ?? "").toLowerCase(),
    ) || product.wholeFishInventory === true;
    const submittedCatalogPrice = Number(item.offerCatalogPrice);
    const catalogPrice = weightedChoice
      ? submittedCatalogPrice
      : Number(fishProduct
        ? product.fishPricePerKg ?? product.price
        : product.price);
    if (!Number.isFinite(catalogPrice) || catalogPrice < 0) {
      return { error: `Could not verify the normal price for "${String(product.name ?? "product")}".` };
    }

    const cuttingOptions = configuredCuttingOptions(entry.cuttingOptions);
    const cuttingOptionId = item.offerCuttingOptionId == null
      ? null
      : idOf(item.offerCuttingOptionId);
    const cuttingOption = cuttingOptionId
      ? cuttingOptions.find((option) => option.id === cuttingOptionId) ?? null
      : null;
    if (cuttingOptionId && !cuttingOption) {
      return { error: "A selected Offer|Bulk cutting option is no longer available." };
    }

    const effectivePrice = isFree ? 0 : priceOverride ?? catalogPrice;
    const cuttingFee = cuttingOption?.price ?? 0;
    const lineBasePrice = effectivePrice + cuttingFee;
    const sectionTitle = String(section.title ?? "").trim();
    resolved.push({
      ...item,
      name: String(product.name ?? item.name ?? "Product"),
      offerSectionId: sectionId,
      offerSectionTitle: sectionTitle || "Offer|Bulk",
      offerCatalogPrice: catalogPrice,
      offerEffectivePrice: effectivePrice,
      offerIsFree: isFree,
      offerCuttingOptionId: cuttingOption?.id ?? null,
      offerCuttingOption: cuttingOption,
      basePrice: lineBasePrice,
      price: lineBasePrice,
    });
  }

  const sectionIdsWithFreeItems = new Set(
    resolved
      .filter((item) => item.offerIsFree === true)
      .map((item) => idOf(item.offerSectionId)),
  );
  for (const sectionId of sectionIdsWithFreeItems) {
    const hasPaidProduct = resolved.some((item) =>
      idOf(item.offerSectionId) === sectionId &&
      item.offerIsFree !== true &&
      Number(item.offerEffectivePrice) > 0 &&
      Number(item.quantity) > 0,
    );
    if (!hasPaidProduct) {
      return {
        error: "Add at least one paid product from the same Offer|Bulk section to keep its free item.",
      };
    }
  }

  return { items: resolved };
}
