import type { ComboItem, Product } from "@shared/schema";
import {
  getProductVariantKey,
  type ProductWeightVariant,
} from "@/lib/productVariants";

type ComboItemWithOption = ComboItem & {
  weightKg?: number | null;
  optionId?: string | null;
  batchId?: string | null;
  variantKey?: string | null;
};

function parseWeightKg(value: string): number | null {
  const match = value.match(/(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilograms?|g|gm|gms|grams?)\b/i);
  if (!match) return null;

  const amount = Number(match[1].replace(",", "."));
  if (!Number.isFinite(amount)) return null;
  return match[2].toLowerCase().startsWith("k") ? amount : amount / 1000;
}

function getWeightFromComboName(
  comboName: string,
  item: ComboItem,
  product: Product,
): number | null {
  const names = [item.label, product.name]
    .map((name) => name.replace(/\s*\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const normalizedComboName = comboName.toLowerCase();

  for (const name of names) {
    let nameIndex = normalizedComboName.indexOf(name);
    while (nameIndex >= 0) {
      const beforeName = normalizedComboName.slice(0, nameIndex);
      const afterName = normalizedComboName.slice(nameIndex + name.length);
      const prefixMatch = beforeName.match(
        /(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilograms?|g|gm|gms|grams?)\s*$/i,
      );
      const suffixMatch = afterName.match(
        /^\s*(?:[-:–]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilograms?|g|gm|gms|grams?)\b/i,
      );
      const weight = parseWeightKg(prefixMatch?.[0] ?? suffixMatch?.[0] ?? "");
      if (weight != null) return weight;
      nameIndex = normalizedComboName.indexOf(name, nameIndex + name.length);
    }
  }

  return null;
}

function findVariantForWeight(
  variants: ProductWeightVariant[],
  weightKg: number,
): ProductWeightVariant | undefined {
  return variants
    .filter((variant) => {
      const minWeight = variant.minWeightKg ?? variant.weightKg;
      const maxWeight = variant.maxWeightKg ?? variant.weightKg;
      return weightKg >= minWeight - 0.001 && weightKg <= maxWeight + 0.001;
    })
    .sort(
      (left, right) =>
        Math.abs(left.weightKg - weightKg) - Math.abs(right.weightKg - weightKg),
    )[0];
}

export function resolveComboIncludedVariant(
  comboName: string,
  item: ComboItem,
  product: Product,
): ProductWeightVariant | undefined {
  const variants = product.weightVariants ?? [];
  if (variants.length === 0) return undefined;

  const optionItem = item as ComboItemWithOption;
  if (optionItem.variantKey) {
    const variant = variants.find(
      (candidate) => getProductVariantKey(candidate) === optionItem.variantKey,
    );
    if (variant) return variant;
  }
  if (optionItem.batchId) {
    const variant = variants.find((candidate) => candidate.batchId === optionItem.batchId);
    if (variant) return variant;
  }
  if (optionItem.optionId) {
    const variant = variants.find((candidate) => candidate.optionId === optionItem.optionId);
    if (variant) return variant;
  }

  const includedWeight = optionItem.weightKg ?? getWeightFromComboName(comboName, item, product);
  if (includedWeight != null && Number.isFinite(includedWeight)) {
    const variant = findVariantForWeight(variants, includedWeight);
    if (variant) return variant;
  }

  const isPerKilogram = /\bkg\b/i.test(product.unit ?? "");
  const basePrice = Number(product.price);
  if (isPerKilogram && product.price != null && Number.isFinite(basePrice)) {
    const baseUnitVariant = variants.find(
      (variant) => Math.abs(variant.price - basePrice) < 0.01,
    );
    if (baseUnitVariant) return baseUnitVariant;
  }

  return variants.length === 1 ? variants[0] : undefined;
}
