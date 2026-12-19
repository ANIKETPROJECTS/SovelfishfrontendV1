export type OrderItemForDisplay = {
  productId?: string | number | null;
  name?: string | null;
  price?: number | null;
  quantity?: number | null;
  imageUrl?: string | null;
  addOns?: Array<{
    addOnProductId?: string | null;
    name?: string | null;
    price?: number | null;
    quantity?: number | null;
    imageUrl?: string | null;
  }> | null;
};

export type OrderDisplayLine = {
  key: string;
  productId: string | number;
  name: string;
  price: number;
  quantity: number;
  imageUrl?: string | null;
  isAddOn: boolean;
};

export function getOrderDisplayLines(
  items: readonly OrderItemForDisplay[],
): OrderDisplayLine[] {
  return items.flatMap((item, itemIndex) => {
    const parentLine: OrderDisplayLine = {
      key: `${itemIndex}:product`,
      productId: item.productId ?? `order-item-${itemIndex}`,
      name: item.name || "Product",
      price: Number.isFinite(Number(item.price)) ? Number(item.price) : 0,
      quantity: Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 0,
      imageUrl: item.imageUrl ?? null,
      isAddOn: false,
    };
    const addOnLines = (item.addOns ?? []).flatMap((addOn, addOnIndex) => {
      const name = typeof addOn.name === "string" ? addOn.name.trim() : "";
      const price = Number(addOn.price);
      const quantity = Number(addOn.quantity);
      const addOnProductId = String(addOn.addOnProductId ?? "").trim();
      if (
        !name ||
        !addOnProductId ||
        addOn.price == null ||
        !Number.isFinite(price) ||
        price < 0 ||
        !Number.isInteger(quantity) ||
        quantity < 1
      ) {
        return [];
      }
      return [{
        key: `${itemIndex}:add-on:${addOnProductId}:${addOnIndex}`,
        productId: addOnProductId,
        name,
        price,
        quantity,
        imageUrl: addOn.imageUrl ?? null,
        isAddOn: true,
      }];
    });
    return [parentLine, ...addOnLines];
  });
}

export function getOrderItemsSubtotal(items: readonly OrderItemForDisplay[]): number {
  return getOrderDisplayLines(items).reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );
}
