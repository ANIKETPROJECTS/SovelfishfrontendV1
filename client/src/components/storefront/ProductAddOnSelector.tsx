import { useMemo } from "react";
import { AlertCircle, Minus, Plus, RefreshCw, Sparkles } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { AddOnProduct, AddOnProductsResponse } from "@/hooks/use-add-on-products";
import { useHub } from "@/context/HubContext";
import { isAddOnCompatible, isAddOnLookupCandidate, type AddOnMainProduct } from "@/lib/addOnCompatibility";
import { resolveProductImageUrl } from "@/lib/productImageUrl";
import { formatStorePrice } from "@/lib/productVariants";

type ProductAddOnSelectorProps = {
  products: AddOnProduct[];
  isReady: boolean;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  quantities: Record<string, number>;
  onQuantityChange: (productId: string, quantity: number) => void;
};

export function useProductAddOns(product: AddOnMainProduct) {
  const { selectedSubHub, isHubReady } = useHub();
  const mainProductIds = useMemo(
    () => isAddOnLookupCandidate(product)
      ? [String(product.originalId ?? product.id)]
      : [],
    [product.id, product.originalId, product.isPreviewOnly, product.isCombo, product.isPreorderCheckout],
  );
  const subHubId = selectedSubHub?.id;
  const addOnQuery = useQuery<AddOnProductsResponse>({
    queryKey: ["/api/checkout/add-on-products", subHubId, mainProductIds],
    enabled: Boolean(isHubReady && subHubId && mainProductIds.length),
    staleTime: 30_000,
    queryFn: async () => {
      const params = new URLSearchParams({
        subHubId: String(subHubId),
        mainProductIds: mainProductIds.join(","),
      });
      const response = await fetch(`/api/checkout/add-on-products?${params.toString()}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.message || "Optional extras could not be loaded.");
      }
      return result as AddOnProductsResponse;
    },
  });
  const products = useMemo(
    () => (addOnQuery.data?.addOnProducts ?? []).filter((item) => isAddOnCompatible(item, product)),
    [addOnQuery.data?.addOnProducts, product],
  );
  return {
    products,
    isEligible: isAddOnLookupCandidate(product),
    isReady: Boolean(isHubReady && subHubId),
    isLoading: addOnQuery.isLoading,
    error: addOnQuery.error,
    isError: addOnQuery.isError,
    retry: () => addOnQuery.refetch(),
  };
}

export function ProductAddOnSelector({
  products,
  isReady,
  isLoading,
  error,
  onRetry,
  quantities,
  onQuantityChange,
}: ProductAddOnSelectorProps) {

  return (
    <section
      className="overflow-hidden rounded-2xl border border-[#d9e1eb] bg-[#f7f9fc]"
      aria-labelledby="product-addons-heading"
      data-testid="product-addon-selector"
    >
      <div className="flex items-center gap-3 border-b border-[#e4eaf1] px-4 py-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-[#1B324D] shadow-sm">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="product-addons-heading" className="text-sm font-bold text-[#1B324D] sm:text-base">
            Ready-to-cook mixes
          </h2>
        </div>
      </div>

      {!isReady ? (
        <p className="px-4 py-3 text-sm text-slate-600">Choose your delivery location to see matching extras.</p>
      ) : isLoading ? (
        <div className="space-y-2.5 p-3" aria-label="Loading optional extras">
          {[0, 1].map((item) => (
            <div key={item} className="flex animate-pulse items-center gap-3 rounded-xl bg-white p-3">
              <div className="h-12 w-12 rounded-lg bg-slate-100" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-2/3 rounded bg-slate-100" />
                <div className="h-2.5 w-1/3 rounded bg-slate-100" />
              </div>
              <div className="h-8 w-16 rounded-full bg-slate-100" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex items-start gap-2.5 px-4 py-3.5" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-rose-800">Extras are temporarily unavailable</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
              {error instanceof Error ? error.message : "Please try again. You can still add the main product."}
            </p>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#cbd6e2] bg-white px-3 py-2 text-xs font-semibold text-[#1B324D] transition hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : products.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-600">No extras are available for this catch right now.</p>
      ) : (
        <div className="space-y-2 p-3">
          <div className="flex items-start gap-2 rounded-lg border border-[#c7d8e8] bg-[#edf4fa] px-2.5 py-2 text-[11px] leading-snug text-[#1B324D]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <p>
              <span className="font-bold">Important:</span>{" "}
              Extras stay with this item and are counted separately.
            </p>
          </div>
          {products.map((item) => {
            const selectedQuantity = quantities[String(item.id)] ?? 0;
            const unitLabel = item.weight || item.unit;
            return (
              <AddOnChoice
                key={item.id}
                item={item}
                unitLabel={unitLabel}
                quantity={selectedQuantity}
                onQuantityChange={(quantity) => onQuantityChange(String(item.id), quantity)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

function AddOnChoice({
  item,
  unitLabel,
  quantity,
  onQuantityChange,
}: {
  item: AddOnProduct;
  unitLabel?: string | null;
  quantity: number;
  onQuantityChange: (quantity: number) => void;
}) {
  return (
    <div
      className={`flex items-center gap-3 rounded-xl border bg-white p-2.5 transition-colors ${
        quantity > 0 ? "border-[#1B324D]/35 shadow-[0_2px_8px_rgba(27,50,77,.07)]" : "border-[#e5eaf0]"
      }`}
      data-testid={`product-addon-${item.id}`}
    >
      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#eef2f6]">
        {item.imageUrl ? (
          <img
            src={resolveProductImageUrl(item.imageUrl) ?? undefined}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Extra
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 break-words text-sm font-semibold leading-snug text-[#1B324D]">
          {item.name.replace(/^Ready-to-Cook\s+/i, "")}
        </p>
        {unitLabel && <p className="mt-0.5 text-xs leading-tight text-slate-500">{unitLabel}</p>}
        <p className="mt-1 text-xs font-bold text-[#1B324D]">₹{formatStorePrice(Number(item.price))}</p>
      </div>
      {quantity > 0 ? (
        <div className="flex shrink-0 items-center gap-1 rounded-full bg-[#edf1f6] p-1">
          <button
            type="button"
            aria-label={`Remove one ${item.name}`}
            onClick={() => onQuantityChange(Math.max(0, quantity - 1))}
            className="grid h-7 w-7 place-items-center rounded-full text-[#1B324D] transition hover:bg-white"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-5 text-center text-xs font-bold text-[#1B324D]" aria-live="polite">{quantity}</span>
          <button
            type="button"
            aria-label={`Add one ${item.name}`}
            disabled={quantity >= 99}
            onClick={() => onQuantityChange(Math.min(99, quantity + 1))}
            className="grid h-7 w-7 place-items-center rounded-full text-[#1B324D] transition hover:bg-white disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onQuantityChange(1)}
          className="shrink-0 rounded-full border border-[#1B324D] px-3.5 py-2 text-xs font-bold text-[#1B324D] transition hover:bg-[#1B324D] hover:text-white"
        >
          Add
        </button>
      )}
    </div>
  );
}
