import { useId, useState } from "react";
import { Plus, Minus, Info, Fish } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCart } from "@/context/CartContext";
import { useLocation } from "wouter";
import type { Product } from "@shared/schema";
import type { OfferBulkItem } from "@shared/schema";
import {
  asVariantCartProduct,
  canChoosePreorderWeight,
  formatProductWeight,
  formatStorePrice,
  getProductVariantKey,
  sortProductWeightVariants,
} from "@/lib/productVariants";
import type { ProductWeightVariant } from "@/lib/productVariants";
import { resolveProductImageUrl } from "@/lib/productImageUrl";
import noImageImg from "@/assets/coming-soon.png";
import { normalizePreorderAvailability, findFirstPreorderDateKey } from "@shared/preorderAvailability";
import { addDaysToDateKey, getIndiaDateKey } from "@shared/nextDayDelivery";

type ProductCardProps = {
  product: Product;
  preorderContext?: boolean;
  offerBulk?: {
    offerId: string;
    offerName: string;
    sectionId: string;
    sectionTitle: string;
    entry: OfferBulkItem;
  };
  disableNavigation?: boolean;
  onProductClick?: () => void;
  detailVariantKey?: string;
  brandText?: boolean;
  compactBrandCard?: boolean;
};

type SingleProductCardProps = ProductCardProps & {
  weightOptions?: ProductWeightVariant[];
  selectedVariantKey?: string;
  onWeightChange?: (variantKey: string) => void;
};

const DUMMY_DETAILS: Record<string, { pieces: string; serves: string }> = {
  Fish:    { pieces: "2-3 Pieces", serves: "Serves 3" },
  Prawns:  { pieces: "20-25 Pieces", serves: "Serves 3" },
  Chicken: { pieces: "2-4 Pieces", serves: "Serves 4" },
  Mutton:  { pieces: "6-8 Pieces", serves: "Serves 4" },
  Masalas: { pieces: "1 Pack", serves: "Serves 6" },
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function getPreorderAvailabilityLabel(product: Product): string {
  const availability = product.preorderAvailability;
  const firstFutureDate = addDaysToDateKey(getIndiaDateKey(), 1);
  if (!findFirstPreorderDateKey(firstFutureDate, [availability])) {
    return "No eligible future dates";
  }
  const rule = normalizePreorderAvailability(availability);
  if (rule.type === "all") return "Available on future dates";
  if (rule.type === "weekdays") {
    const days = (rule.weekdays ?? []).map((day) => WEEKDAY_LABELS[day]).join(", ");
    return days ? `Available: ${days}` : "No eligible future dates";
  }
  const dateLabel = (dateKey?: string) => {
    if (!dateKey) return "";
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });
  };
  const range = rule.startDate && rule.endDate
    ? `${dateLabel(rule.startDate)}–${dateLabel(rule.endDate)}`
    : rule.startDate
      ? `from ${dateLabel(rule.startDate)}`
      : `until ${dateLabel(rule.endDate)}`;
  if (rule.type === "date_range") return `Available ${range}`;
  const days = (rule.weekdays ?? []).map((day) => WEEKDAY_LABELS[day]).join(", ");
  return `Available ${range}${days ? ` · ${days}` : ""}`;
}

export function ProductCard(props: ProductCardProps) {
  const isWholeFish = props.product.fishInventoryMode === "whole_fish" ||
    props.product.wholeFishInventory === true;
  if (props.preorderContext && isWholeFish) {
    const defaultFish = props.product.preorderWeightVariants?.[0] ??
      props.product.weightVariants?.[0];
    if (defaultFish) {
      return (
        <SingleProductCard
          {...props}
          product={{ ...asVariantCartProduct(props.product, defaultFish), unit: "Per fish" }}
          detailVariantKey={undefined}
        />
      );
    }
  }

  const variants = props.preorderContext
    ? canChoosePreorderWeight(props.product)
      ? props.product.preorderWeightVariants ?? []
      : []
    : props.product.weightVariants ?? [];
  if (variants.length === 0) return <SingleProductCard {...props} />;
  return <WeightVariantProductCard {...props} variants={variants} />;
}

function WeightVariantProductCard({
  product,
  variants,
  ...props
}: ProductCardProps & { variants: ProductWeightVariant[] }) {
  const requestedVariant = variants.find(
    (variant) => getProductVariantKey(variant) === props.detailVariantKey,
  );
  const [selectedVariantKey, setSelectedVariantKey] = useState(() =>
    getProductVariantKey(requestedVariant ?? variants[0]),
  );
  const selectedVariant = variants.find(
    (variant) => getProductVariantKey(variant) === selectedVariantKey,
  ) ?? variants[0];
  const variantKey = getProductVariantKey(selectedVariant);

  return (
    <SingleProductCard
      {...props}
      product={asVariantCartProduct(product, selectedVariant)}
      detailVariantKey={variantKey}
      weightOptions={variants}
      selectedVariantKey={variantKey}
      onWeightChange={setSelectedVariantKey}
    />
  );
}

function SingleProductCard({
  product,
  preorderContext = false,
  offerBulk,
  disableNavigation = false,
  onProductClick,
  detailVariantKey,
  brandText = false,
  compactBrandCard = false,
  weightOptions,
  selectedVariantKey,
  onWeightChange,
}: SingleProductCardProps) {
  const weightSelectId = useId();
  const { addToCart, removeFromCart, updateQuantity, items, computeMaxQty } = useCart();
  const [, setLocation] = useLocation();
  const cartProduct = product;
  const originalProductId = (product as Product & { originalId?: string }).originalId ?? product.id;
  const isSaleVariantCard = Boolean((product as Product & { originalId?: string }).originalId);
  const isUnavailable = product.status === "unavailable" && !preorderContext;

  const cartItem = offerBulk ? undefined : items.find(i => String(i.id) === String(cartProduct.id));
  const qty = offerBulk ? 0 : cartItem?.quantity ?? 0;

  const getFallbackImage = (_category: string) => noImageImg;

  const dummyFallback = DUMMY_DETAILS[product.category] ?? DUMMY_DETAILS["Fish"];
  const piecesText = product.pieces || null;
  const servesText = product.serves || null;
  const displayPrice = product.price;
  const hasDiscount = !offerBulk && product.originalPrice != null && product.price != null && product.originalPrice > product.price;
  const discountPct = hasDiscount ? Math.round((product.originalPrice! - product.price!) / product.originalPrice! * 100) : null;
  const strikePrice = hasDiscount ? product.originalPrice! : null;
  const weightOptionList = sortProductWeightVariants(weightOptions ?? []);
  const showWeightSelector = weightOptionList.length > 1;

  const maxQty = computeMaxQty(
    (cartItem ?? {
      ...cartProduct,
      quantity: 0,
      ...(preorderContext ? { isPreorderCheckout: true } : {}),
    }) as any,
  );
  const getProductDetailPath = () => {
    const query = new URLSearchParams();
    if (preorderContext) query.set("preorder", "1");
    if (offerBulk) query.set("offerId", offerBulk.offerId);
    if (detailVariantKey) query.set("saleOption", detailVariantKey);
    if (showWeightSelector) {
      query.set("showOptions", "1");
    }
    const search = query.toString();
    return `/product/${originalProductId}${search ? `?${search}` : ""}`;
  };

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    setLocation(getProductDetailPath());
  };

  const handleIncrease = (e: React.MouseEvent) => {
    e.stopPropagation();
    addToCart({ ...cartProduct, isPreorderCheckout: preorderContext } as any);
  };

  const handleDecrease = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (qty <= 1) {
      removeFromCart(cartProduct.id);
    } else {
      updateQuantity(cartProduct.id, qty - 1);
    }
  };

  return (
    <div
      className={`${offerBulk
        ? "group relative flex w-full flex-row gap-3 bg-transparent"
        : `group relative flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all duration-200 hover:shadow-md ${
            brandText && compactBrandCard ? "h-auto max-w-[320px] self-start" : "h-full"
          }`
      } ${onProductClick || !disableNavigation ? "cursor-pointer" : ""}`}
      onClick={onProductClick ?? (disableNavigation ? undefined : () => setLocation(getProductDetailPath()))}
    >
      <div className={`relative overflow-hidden bg-slate-100 ${
        offerBulk
          ? "h-24 w-24 shrink-0 rounded-xl sm:h-28 sm:w-28"
          : "aspect-square w-full"
      }`}>
        {brandText && preorderContext && !product.imageUrl ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-slate-100 px-4 text-center text-[#1B324D]">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-white shadow-sm">
              <Fish className="h-9 w-9" aria-hidden="true" />
            </span>
            <span className="max-w-[14rem] text-sm font-bold leading-snug sm:text-base">
              Fresh catch photo coming soon
            </span>
          </div>
        ) : (
          <img
            src={resolveProductImageUrl(product.imageUrl) || getFallbackImage(product.category)}
            alt={product.name}
            loading="lazy"
            decoding="async"
            className={`h-full w-full object-cover transition-transform duration-700 ${
              isUnavailable ? "grayscale opacity-60" : "group-hover:scale-110"
            }`}
          />
        )}

        <div className="absolute top-2 left-2 flex flex-col gap-1">
          {product.status === "limited" && (
            <Badge variant="outline" className="bg-amber-500/90 backdrop-blur text-white border-none shadow-sm py-0.5 text-[10px] h-5">
              Limited
            </Badge>
          )}
          {!preorderContext && product.status === "unavailable" && (
            <Badge
              variant="outline"
              className={brandText
                ? "h-auto rounded-full border-none bg-white px-2.5 py-1 text-xs font-bold text-[#7B3A14] shadow-sm"
              : "bg-rose-600/90 backdrop-blur text-white border-none shadow-sm py-0.5 text-[10px] h-5"}
            >
              Sold Out
            </Badge>
          )}
        </div>
        {preorderContext && (
          <span className="absolute right-2 top-2 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-[#1B324D] shadow-sm">
            Preorder
          </span>
        )}

        {product.status === "limited" && product.limitedStockNote && (
          <div className="absolute bottom-2 left-2 right-2">
            <div className="bg-black/60 backdrop-blur rounded px-2 py-1 text-[10px] font-medium text-white shadow-sm flex items-center gap-1">
              <Info className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{product.limitedStockNote}</span>
            </div>
          </div>
        )}
      </div>

      <div className={`flex min-w-0 flex-col ${
        offerBulk
          ? "flex-1 bg-transparent px-0 pb-0 pt-0"
          : `${brandText && !compactBrandCard ? "flex-1" : "flex-none"} bg-white px-3 pb-3 pt-2.5 sm:px-3.5`
      }`}>
        <h3 className="font-sans text-sm font-semibold leading-snug text-foreground mb-1 line-clamp-2 sm:text-base">
          {product.name}
        </h3>
        {offerBulk?.entry.weightOptions?.length ? (
          <p className="mb-1 text-[11px] font-medium text-muted-foreground">
            Offer weight choices available
          </p>
        ) : null}

        {showWeightSelector && (
          <div className="mb-2" onClick={(event) => event.stopPropagation()}>
            <label htmlFor={weightSelectId} className="sr-only">
              Choose weight for {product.name}
            </label>
            <Select
              value={selectedVariantKey ?? getProductVariantKey(weightOptionList[0])}
              onValueChange={(value) => onWeightChange?.(value)}
            >
              <SelectTrigger
                id={weightSelectId}
                onClick={(event) => event.stopPropagation()}
                aria-label={`Choose weight for ${product.name}`}
                data-testid={`select-product-weight-${originalProductId}`}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-medium text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent
                className="border-slate-200 bg-white text-[#1B324D] shadow-lg"
                viewportClassName="h-auto max-h-[136px] overflow-y-auto"
              >
                {weightOptionList.map((variant, index) => {
                  const sameLabelVariants = weightOptionList.filter(
                    (option) => option.label === variant.label,
                  );
                  const duplicateIndex = weightOptionList
                    .slice(0, index)
                    .filter((option) => option.label === variant.label).length + 1;
                  const label = variant.averageWeightLabel
                    ? `${variant.label} (avg. ${variant.averageWeightLabel})`
                    : variant.label;
                  const uniqueLabel = sameLabelVariants.length > 1
                    ? `${label} · ${variant.saleType === "whole_fish" ? "Fish" : "Option"} ${duplicateIndex}`
                    : label;
                  return (
                    <SelectItem
                      key={`${getProductVariantKey(variant)}-${index}`}
                      value={getProductVariantKey(variant)}
                    >
                      {uniqueLabel}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        )}

        {preorderContext && (
          <p className="mb-2 text-xs font-medium leading-snug text-muted-foreground sm:text-sm" data-testid={`preorder-availability-${product.id}`}>
            {getPreorderAvailabilityLabel(product)}
          </p>
        )}

        {isSaleVariantCard && product.unit && !showWeightSelector && (
          <p className="mb-2 text-xs leading-snug text-muted-foreground sm:text-sm">
            {product.unit}
          </p>
        )}

        {!isSaleVariantCard && (
          <div className="mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-normal text-muted-foreground sm:text-sm">
            {product.grossWeight && (
              <>
                <span className="whitespace-nowrap font-medium text-foreground/80">{formatProductWeight(product.grossWeight, "gross")}</span>
                <span className="text-muted-foreground/50">|</span>
              </>
            )}
            {product.netWeight && (
              <>
                <span className="whitespace-nowrap font-medium text-foreground/80">{formatProductWeight(product.netWeight, "net")}</span>
                {piecesText && <span className="text-muted-foreground/50">|</span>}
              </>
            )}
            {piecesText && (
              <span className="whitespace-nowrap font-medium text-foreground/80">{piecesText}</span>
            )}
          </div>
        )}

        <div className={`flex items-center justify-between ${brandText && !compactBrandCard ? "mt-auto pt-0.5" : brandText ? "mt-2 pt-0.5" : "mt-auto pt-1"}`}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-base font-bold text-foreground sm:text-lg">
              {offerBulk?.entry.isFree ? "Free" : `₹${formatStorePrice(displayPrice)}`}
            </span>
            {!isSaleVariantCard && <span className="text-[11px] text-muted-foreground">{product.unit}</span>}
            {strikePrice && <span className="text-xs text-muted-foreground line-through">₹{strikePrice}</span>}
            {discountPct && <span className="text-xs font-semibold text-emerald-700">{discountPct}% off</span>}
          </div>

          {isUnavailable ? (
            <Button
              disabled
              aria-label={`${cartProduct.name} is out of stock`}
              className={`rounded-full shadow-sm flex items-center justify-center shrink-0 ${
                brandText
                  ? "h-9 min-w-[68px] px-3 text-sm font-bold bg-slate-100 text-muted-foreground disabled:opacity-100"
                  : "w-9 h-9 p-0 text-white shadow-md bg-muted"
              }`}
              size={brandText ? "default" : "icon"}
            >
              <span className={brandText ? "" : "text-[10px]"}>Out</span>
            </Button>
          ) : qty === 0 ? (
            <Button
              onClick={handleAdd}
              disabled={maxQty <= 0}
              aria-label={`Choose options for ${cartProduct.name}`}
              data-testid={`button-add-product-${cartProduct.id}`}
              className={`rounded-full leading-none shadow-sm flex items-center justify-center shrink-0 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0 disabled:hover:shadow-sm ${
                brandText
                  ? "h-9 min-w-[68px] px-3 text-sm font-bold bg-primary text-white hover:brightness-105"
                  : "h-9 min-w-[56px] px-3 text-sm font-semibold text-white bg-primary hover:brightness-110"
              }`}
            >
              {offerBulk ? "Select" : "Buy"}
            </Button>
          ) : (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-0 rounded-full bg-primary shadow-md overflow-hidden shrink-0"
              data-testid={`stepper-product-${cartProduct.id}`}
            >
              <button
                onClick={handleDecrease}
                data-testid={`button-decrease-product-${cartProduct.id}`}
                className="w-7 h-7 flex items-center justify-center text-white hover:bg-white/20 transition-colors"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="text-white font-semibold text-xs min-w-[24px] text-center select-none">
                {qty}
              </span>
              <button
                onClick={handleIncrease}
                disabled={qty >= maxQty}
                data-testid={`button-increase-product-${cartProduct.id}`}
                className="w-7 h-7 flex items-center justify-center text-white hover:bg-white/20 transition-colors disabled:opacity-40"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
