import type { AddOnProduct } from "@/hooks/use-add-on-products";

export type AddOnMainProduct = {
  id: string | number;
  originalId?: string;
  category?: string | null;
  isPreviewOnly?: boolean;
  isCombo?: boolean;
  isPreorderCheckout?: boolean;
};

export function isAddOnLookupCandidate(item: AddOnMainProduct): boolean {
  const productId = item.originalId ?? String(item.id);
  return /^[a-f\d]{24}$/i.test(productId) &&
    !item.isPreviewOnly &&
    !item.isCombo &&
    !item.isPreorderCheckout;
}

export function isAddOnCompatible(
  product: AddOnProduct,
  item: AddOnMainProduct,
): boolean {
  const category = String(item.category ?? "").trim().toLocaleLowerCase("en-IN");
  return Boolean(category) &&
    product.standalonePurchaseAllowed === false &&
    Array.isArray(product.compatibleCategories) &&
    product.compatibleCategories.some((compatibleCategory) => {
      const normalized = String(compatibleCategory).trim().toLocaleLowerCase("en-IN");
      return normalized && (
        normalized === category ||
        normalized.includes(category) ||
        category.includes(normalized)
      );
    });
}
