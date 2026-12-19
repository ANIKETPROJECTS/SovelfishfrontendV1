export interface CityAreaOption {
  id?: string;
  name: string;
  charge: number;
}

export function normalizeCityAreaName(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFKC").trim().toLocaleLowerCase("en-IN")
    : "";
}

export function findCityAreaOption(
  options: readonly CityAreaOption[],
  requestedName: unknown,
): CityAreaOption | null {
  const normalized = normalizeCityAreaName(requestedName);
  if (!normalized) return null;
  return options.find((option) =>
    normalizeCityAreaName(option.name) === normalized &&
    Number.isFinite(option.charge) &&
    option.charge >= 0,
  ) ?? null;
}

export function priceItemsForCityArea<
  T extends { price: number | null; basePrice?: number | null; quantity: number },
>(
  items: readonly T[],
  cityArea: CityAreaOption,
): Array<T & { basePrice: number; price: number; cityArea: string; cityAreaCharge: number }> {
  return items.map((item) => {
    const basePrice = item.basePrice == null ? item.price : item.basePrice;
    if (basePrice == null || !Number.isFinite(basePrice) || basePrice < 0) {
      throw new Error("An item has an invalid base price.");
    }
    return {
      ...item,
      basePrice,
      price: basePrice,
      cityArea: cityArea.name,
      cityAreaCharge: 0,
    };
  });
}

export function getCityAreaDeliveryCharge(cityArea: CityAreaOption): number {
  if (!Number.isFinite(cityArea.charge) || cityArea.charge < 0) {
    throw new Error("Invalid city-area delivery fee.");
  }
  return cityArea.charge;
}

export function sumPricedItems(
  items: readonly {
    price: number;
    quantity: number;
    addOns?: readonly { price: number; quantity: number }[];
  }[],
): number {
  return items.reduce(
    (sum, item) =>
      sum +
      item.price * item.quantity +
      (item.addOns ?? []).reduce(
        (addOnSum, addOn) => addOnSum + addOn.price * addOn.quantity,
        0,
      ),
    0,
  );
}
