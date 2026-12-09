type OfferCuttingOption = {
  id: string;
  name: string;
  price: number;
};

type OfferWeightOption = {
  id: string;
  weight: string;
  priceOverride: number | null;
  pieces: string | null;
  serves: string | null;
};

type OfferBulkSection = {
  _id?: unknown;
  id?: unknown;
  title?: unknown;
  type?: unknown;
  isActive?: unknown;
};

type BulkOfferRecord = {
  _id?: unknown;
  id?: unknown;
  name?: unknown;
  sectionId?: unknown;
  sortOrder?: unknown;
  isActive?: unknown;
  items?: unknown;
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
  "offerId",
  "offerName",
  "offerSectionId",
  "offerSectionTitle",
  "offerCatalogPrice",
  "offerEffectivePrice",
  "offerIsFree",
  "offerWeightOptionId",
  "offerWeightOption",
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

function configuredWeightOptions(value: unknown): OfferWeightOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const option = raw as Record<string, unknown>;
    const id = idOf(option.id);
    const weight = typeof option.weight === "string" ? option.weight.trim() : "";
    const rawPrice = option.priceOverride;
    const priceOverride = rawPrice == null ||
      (typeof rawPrice === "string" && rawPrice.trim() === "")
      ? null
      : Number(rawPrice);
    if (
      !id ||
      !weight ||
      (priceOverride != null && (!Number.isFinite(priceOverride) || priceOverride < 0))
    ) {
      return [];
    }
    const optionalText = (value: unknown) =>
      typeof value === "string" && value.trim() ? value.trim() : null;
    return [{
      id,
      weight,
      priceOverride,
      pieces: optionalText(option.pieces),
      serves: optionalText(option.serves),
    }];
  });
}

function isOfferLine(item: Record<string, any>): boolean {
  return idOf(item.offerId) !== "" && idOf(item.offerSectionId) !== "";
}

function hasOfferData(item: Record<string, any>): boolean {
  return isOfferLine(item) || OFFER_ITEM_FIELDS.some((field) => item[field] !== undefined);
}

/**
 * Resolves offer-specific prices and cutting choices from the current menu.
 * This is intentionally separate from product catalog data: the offer never
 * mutates the product's normal price or cutting methods.
 */
export function resolveOfferBulkOrderItems(
  rawItems: readonly Record<string, any>[],
  sections: readonly OfferBulkSection[],
  offers: readonly BulkOfferRecord[],
  products: readonly OfferBulkProduct[],
): { items?: Record<string, any>[]; error?: string } {
  const items = rawItems.map((item) => ({ ...item }));
  const offerLinesExist = items.some(hasOfferData);
  if (!offerLinesExist) return { items };

  if (items.some((item) => hasOfferData(item) && !isOfferLine(item))) {
    return { error: "Offer pricing is missing its offer or section reference. Please refresh the cart." };
  }

  const sectionsById = new Map(
    sections
      .filter((section) => section.type === "offer_bulk" && section.isActive !== false)
      .map((section) => [idOf(section._id ?? section.id), section]),
  );
  const offersById = new Map(
    offers
      .filter((offer) => offer.isActive !== false)
      .map((offer) => [idOf(offer._id ?? offer.id), offer]),
  );
  const productsById = new Map(products.map((product) => [idOf(product._id ?? product.id), product]));
  const resolved: Record<string, any>[] = [];

  for (const item of items) {
    if (!isOfferLine(item)) {
      resolved.push(item);
      continue;
    }

    const sectionId = idOf(item.offerSectionId);
    const offerId = idOf(item.offerId);
    const section = sectionsById.get(sectionId);
    const offer = offersById.get(offerId);
    const productId = idOf(item.productId);
    const product = productsById.get(productId);
    if (!section || !offer || idOf(offer.sectionId) !== sectionId || !product || product.isArchived === true) {
      return { error: "An Offer|Bulk item is no longer available. Please refresh your cart." };
    }

    const configuredItems = Array.isArray(offer.items) ? offer.items : [];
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
    const weightOptions = configuredWeightOptions(entry.weightOptions);
    const weightOptionId = item.offerWeightOptionId == null
      ? null
      : idOf(item.offerWeightOptionId);
    const weightOption = weightOptionId
      ? weightOptions.find((option) => option.id === weightOptionId) ?? null
      : null;
    if (
      (weightOptionId && !weightOption) ||
      (item.offerWeightOption != null && !weightOptionId)
    ) {
      return { error: "A selected Offer|Bulk weight option is no longer available." };
    }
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

    const itemOfferPrice = priceOverride ?? catalogPrice;
    const effectivePrice = isFree
      ? 0
      : weightOption?.priceOverride ?? itemOfferPrice;
    const cuttingFee = cuttingOption?.price ?? 0;
    const lineBasePrice = effectivePrice + cuttingFee;
    const offerName = String(offer.name ?? "").trim();
    const sectionTitle = String(section.title ?? "").trim();
    resolved.push({
      ...item,
      name: String(product.name ?? item.name ?? "Product"),
      offerId,
      offerName: offerName || "Bulk offer",
      offerSectionId: sectionId,
      offerSectionTitle: sectionTitle || "Offer|Bulk",
      offerCatalogPrice: catalogPrice,
      offerEffectivePrice: effectivePrice,
      offerIsFree: isFree,
      offerWeightOptionId: weightOption?.id ?? null,
      offerWeightOption: weightOption
        ? {
            id: weightOption.id,
            weight: weightOption.weight,
            price: effectivePrice,
            pieces: weightOption.pieces,
            serves: weightOption.serves,
          }
        : null,
      offerCuttingOptionId: cuttingOption?.id ?? null,
      offerCuttingOption: cuttingOption,
      basePrice: lineBasePrice,
      price: lineBasePrice,
    });
  }

  const offerIdsWithFreeItems = new Set(
    resolved
      .filter((item) => item.offerIsFree === true)
      .map((item) => idOf(item.offerId)),
  );
  for (const offerId of offerIdsWithFreeItems) {
    const hasPaidProduct = resolved.some((item) =>
      idOf(item.offerId) === offerId &&
      item.offerIsFree !== true &&
      Number(item.offerEffectivePrice) > 0 &&
      Number(item.quantity) > 0,
    );
    if (!hasPaidProduct) {
      return {
        error: "Add at least one paid product from the same Offer|Bulk offer to keep its free item.",
      };
    }
  }

  return { items: resolved };
}
