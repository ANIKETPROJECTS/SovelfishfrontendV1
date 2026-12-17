import type { Combo, Product } from "@shared/schema";
import { useCart, type CartItem } from "@/context/CartContext";

/** Keep card availability aligned with the combo detail cart limit. */
export function useComboOutOfStock() {
  const { computeMaxQty } = useCart();

  return (combo: Combo, productMap: Record<string, Product>) => {
    const candidate = {
      id: -Math.abs(parseInt(combo.id.slice(-6), 16) || 9999),
      isCombo: true,
      comboIncludes: combo.includes.map((include) => ({
        productId: include.productId,
        quantity: Number.isFinite(Number(include.quantity)) && Number(include.quantity) > 0
          ? Number(include.quantity)
          : 1,
        availableQty: productMap[include.productId]?.availableQty ?? null,
      })),
    } as CartItem;
    return computeMaxQty(candidate) <= 0;
  };
}

export function ComboOutOfStockBadge() {
  return (
    <span className="absolute right-2 top-2 z-10 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#7B3A14] shadow-md">
      Out of Stock
    </span>
  );
}
