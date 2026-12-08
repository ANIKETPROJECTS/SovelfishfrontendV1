type ProductAvailability = {
  status?: string | null;
};

/**
 * Keep catalog order stable while moving sold-out products after orderable ones.
 */
export function sortAvailableProductsFirst<T extends ProductAvailability>(
  products: readonly T[],
): T[] {
  return products
    .map((product, index) => ({ product, index }))
    .sort((a, b) => {
      const availabilityOrder =
        Number(a.product.status === "unavailable") -
        Number(b.product.status === "unavailable");
      return availabilityOrder || a.index - b.index;
    })
    .map(({ product }) => product);
}
