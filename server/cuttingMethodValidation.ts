import {
  isValidCuttingMethodSelection,
  normalizeCuttingMethods,
} from "../shared/cuttingMethods";

type CuttingSelectionItem = {
  productId: string;
  name?: string;
  cuttingMethods?: unknown;
  comboIncludes?: Array<{
    productId: string;
    label?: string;
    cuttingMethods?: unknown;
  }>;
};

type CuttingSelectionProduct = {
  _id: string | { toString(): string };
  name?: string;
  cuttingMethods?: unknown;
};

function validateOneSelection(
  product: CuttingSelectionProduct | undefined,
  itemName: string,
  selectedMethods: unknown,
): string | null {
  if (!product) {
    return Array.isArray(selectedMethods) && selectedMethods.length > 0
      ? `The cutting choices for "${itemName}" have changed. Please update your cart and try again.`
      : null;
  }

  const availableMethods = normalizeCuttingMethods(product.cuttingMethods);
  const selected = Array.isArray(selectedMethods) ? selectedMethods : [];
  const name = product.name ?? itemName;

  if (availableMethods.length > 0 && selected.length === 0) {
    return `Please choose one cutting method for "${name}" before checkout.`;
  }
  if (!isValidCuttingMethodSelection(selected, availableMethods)) {
    return `The cutting choices for "${name}" have changed. Please update your cart and try again.`;
  }
  return null;
}

export function validateOrderCuttingMethods(
  items: CuttingSelectionItem[],
  products: CuttingSelectionProduct[],
): string | null {
  const productsById = new Map(products.map((product) => [String(product._id), product]));

  for (const item of items) {
    if (Array.isArray(item.comboIncludes)) {
      for (const includedItem of item.comboIncludes) {
        const productId = String(includedItem.productId ?? "");
        const error = validateOneSelection(
          productsById.get(productId),
          includedItem.label ?? item.name ?? "combo item",
          includedItem.cuttingMethods,
        );
        if (error) return error;
      }
      continue;
    }

    const productId = String(item.productId ?? "");
    const error = validateOneSelection(
      productsById.get(productId),
      item.name ?? "item",
      item.cuttingMethods,
    );
    if (error) return error;
  }

  return null;
}
