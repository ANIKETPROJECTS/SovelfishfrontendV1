function getSavedPerKgRate(product: any, batch?: any): number | null {
  const rate = Number(batch?.fishPricePerKg ?? product?.fishPricePerKg ?? product?.price);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** Whole-fish preorders use the catalog's saved per-kg rate, never fish count. */
export function getWholeFishPreorderPrice(product: any, batch: any): number | null {
  const weightKg = Number(batch?.fishWeightKg);
  const rate = getSavedPerKgRate(product, batch);
  if (!Number.isFinite(weightKg) || weightKg <= 0 || rate === null) return null;
  return Math.round(weightKg * rate);
}

/** Configured bulk portions are priced from the saved per-kg rate. */
export function getBulkPortionPreorderPrice(product: any, weightKgValue: number): number | null {
  const weightKg = Number(weightKgValue);
  const rate = getSavedPerKgRate(product);
  if (!Number.isFinite(weightKg) || weightKg <= 0 || rate === null) return null;
  return Math.round(weightKg * rate);
}
