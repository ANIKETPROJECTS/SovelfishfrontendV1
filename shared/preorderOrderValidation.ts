import { normalizePreorderMode } from "./productVisibility";
import { isPreorderDateAvailable } from "./preorderAvailability";

export type PreorderOrderItem = {
  productId: string;
  name?: string | null;
};

export type PreorderOrderProduct = {
  _id: string | { toString(): string };
  name?: string;
  preorderMode?: unknown;
  preOrderMode?: unknown;
  preorderAvailability?: unknown;
  isArchived?: boolean;
  status?: string;
  availableQty?: number | null;
  batchExpired?: boolean;
};

export type PreorderOrderCombo = {
  _id: string | { toString(): string };
  name?: string;
  isActive?: boolean;
  includes?: Array<{ productId: string }>;
};

export type PreorderOrderInput = {
  orderType?: string | null;
  deliveryType?: string | null;
  deliveryDate?: string | null;
  items?: PreorderOrderItem[];
};

function isValidDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Apply the customer-facing order-mode rules against products read from the
 * selected hub's database. Product names, order type, and dates from the
 * browser are never treated as proof of preorder eligibility.
 */
export function validatePreorderOrderInput(
  input: PreorderOrderInput,
  products: PreorderOrderProduct[],
  todayKey: string,
  combos: PreorderOrderCombo[] = [],
): string | null {
  const productsById = new Map(products.map((product) => [String(product._id), product]));
  const combosById = new Map(combos.map((combo) => [String(combo._id), combo]));
  const items = input.items ?? [];

  if (input.orderType === "preorder") {
    if (input.deliveryType !== "delivery") {
      return "Preorder orders are available for delivery only.";
    }
    if (!isValidDateKey(input.deliveryDate) || !isValidDateKey(todayKey) || input.deliveryDate <= todayKey) {
      return "Preorder delivery must be scheduled for a valid future date.";
    }
    if (items.length === 0) return "A preorder must contain at least one product.";

    for (const item of items) {
      const product = productsById.get(String(item.productId));
      if (product) {
        if (product.isArchived || product.batchExpired) {
          return `"${product.name ?? item.name ?? "This product"}" is not currently available.`;
        }
        if (!isPreorderDateAvailable(input.deliveryDate, product.preorderAvailability)) {
          return `"${product.name ?? item.name ?? "This product"}" is not available on ${input.deliveryDate}.`;
        }
        continue;
      }

      const combo = combosById.get(String(item.productId));
      if (!combo || combo.isActive === false) {
        return `Product or combo "${item.name || item.productId}" is not available for preorder.`;
      }
      const includedProducts = (combo.includes ?? []).map((include) =>
        productsById.get(String(include.productId)),
      );
      if (includedProducts.length === 0 || includedProducts.some((included) => !included)) {
        return `"${combo.name ?? item.name ?? "This combo"}" has an item that is no longer available.`;
      }
      const unavailableProduct = includedProducts.find((included) =>
        included?.isArchived || included?.batchExpired,
      );
      if (unavailableProduct) {
        return `"${unavailableProduct.name ?? "A combo item"}" is not currently available.`;
      }
      const unavailableDateProduct = includedProducts.find((included) =>
        !isPreorderDateAvailable(input.deliveryDate, included?.preorderAvailability),
      );
      if (unavailableDateProduct) {
        return `"${unavailableDateProduct.name ?? combo.name ?? "This combo"}" is not available on ${input.deliveryDate}.`;
      }
    }
    return null;
  }

  for (const item of items) {
    const product = productsById.get(String(item.productId));
    if (product && normalizePreorderMode(product.preorderMode ?? product.preOrderMode) === "preorder_only") {
      return `"${product.name ?? item.name ?? "This product"}" must be ordered through Preorder.`;
    }
  }
  return null;
}
