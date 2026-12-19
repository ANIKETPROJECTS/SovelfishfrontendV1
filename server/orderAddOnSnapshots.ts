export type OrderAddOnSnapshot = {
  addOnProductId: string;
  name: string;
  price: number;
  quantity: number;
  weight?: string;
  description?: string;
  imageUrl?: string;
};

export function toOrderAddOnSnapshots(value: unknown): OrderAddOnSnapshot[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;

  return value.map((raw: any) => {
    const addOnProductId = String(raw?.addOnProductId ?? "").trim();
    const name = typeof raw?.name === "string" ? raw.name.trim() : "";
    const price = Number(raw?.price);
    const quantity = Number(raw?.quantity);
    if (
      !addOnProductId ||
      !name ||
      raw?.price == null ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      throw new Error("A selected add-on is missing its server-validated order details.");
    }

    return {
      addOnProductId,
      name,
      price,
      quantity,
      ...(typeof raw.weight === "string" ? { weight: raw.weight } : {}),
      ...(typeof raw.description === "string" ? { description: raw.description } : {}),
      ...(typeof raw.imageUrl === "string" ? { imageUrl: raw.imageUrl } : {}),
    };
  });
}
