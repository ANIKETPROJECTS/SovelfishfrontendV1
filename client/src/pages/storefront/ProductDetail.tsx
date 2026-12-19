import { useRoute, useLocation, useSearch } from "wouter";
import { trackMeta } from "@/lib/metaTracking";
import { useProducts } from "@/hooks/use-products";
import { useProductCoupons } from "@/hooks/use-coupons";
import { useCart } from "@/context/CartContext";
import { useCustomer } from "@/context/CustomerContext";
import { TEMPORARY_GUEST_CHECKOUT_ENABLED } from "@shared/temporaryGuestCheckout";
import { Header } from "@/components/storefront/Header";
import { Footer } from "@/components/storefront/Footer";
import { CartDrawer } from "@/components/storefront/CartDrawer";
import { ProductCard } from "@/components/storefront/ProductCard";
import { CuttingMethodSelector } from "@/components/storefront/CuttingMethodSelector";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ChevronLeft, Plus, Minus, Copy, Check, ChefHat, ShoppingBasket,
  ChevronDown, ChevronUp, CalendarDays,
} from "lucide-react";
import { useState, useRef, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { useQuery } from "@tanstack/react-query";
import type {
  OfferBulkCuttingOption,
  OfferBulkWeightOption,
  Product,
  Section,
} from "@shared/schema";
import { useBulkOffers } from "@/hooks/use-bulk-offers";
import { isNormalStorefrontProduct } from "@shared/productVisibility";
import { isStorefrontProductVisible } from "@/lib/storefrontProductVisibility";
import { isValidCuttingMethodSelection } from "@shared/cuttingMethods";
import {
  asVariantCartProduct,
  canChoosePreorderWeight,
  formatProductMetadataValue,
  formatProductWeight,
  getLegacyProductVariantKey,
  formatStorePrice,
  getProductVariantKey,
  sortProductWeightVariants,
} from "@/lib/productVariants";
import { getCartLineId } from "@shared/cuttingMethods";
import { resolveProductImageUrl } from "@/lib/productImageUrl";
import { sortAvailableProductsFirst } from "@/lib/sortAvailableProductsFirst";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { format } from "date-fns";
import {
  findFirstPreorderDateKey,
  isPreorderDateAvailableForAll,
} from "@shared/preorderAvailability";
import { addDaysToDateKey, getIndiaDateKey } from "@shared/nextDayDelivery";
import { ProductAddOnSelector, useProductAddOns } from "@/components/storefront/ProductAddOnSelector";
import type { AddOnProduct } from "@/hooks/use-add-on-products";

import weighScaleIcon from "@assets/weight-scale_1774801344716.png";
import piecesIcon from "@assets/cutlery_1774801395283.png";
import servesIcon from "@assets/hot-food_1774801420499.png";
import iconTimeImg from "@assets/time_1776949603776.png";
import giftCardIconImg from "@/assets/gift-card.png";
import tagIconImg from "@/assets/tag.png";
import noImageImg from "@/assets/coming-soon.png";
import { SeoHead } from "@/components/SeoHead";

function getFallbackImage(_category: string) {
  return noImageImg;
}

const EMPTY_CUTTING_METHODS: string[] = [];

function calendarDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function calendarDateFromKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function CouponCard({ code, description }: { code: string; description: string; color?: string; onApply?: () => void; isApplied?: boolean }) {
  return (
    <div className="flex items-center px-4 py-3 bg-white transition-colors hover:bg-[#fffaf4]">
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <span
          aria-hidden
          className="w-6 h-6 shrink-0 inline-block mt-0.5"
          style={{
            backgroundColor: "#C8651B",
            WebkitMaskImage: `url(${tagIconImg})`,
            maskImage: `url(${tagIconImg})`,
            WebkitMaskRepeat: "no-repeat",
            maskRepeat: "no-repeat",
            WebkitMaskSize: "contain",
            maskSize: "contain",
            WebkitMaskPosition: "center",
            maskPosition: "center",
          }}
        />
        <div className="min-w-0 flex-1">
          <span
            className="font-mono inline-block rounded-full px-3 py-1 text-sm font-bold tracking-wider text-white"
            style={{ backgroundColor: "#8B3A0F", color: "#FFFFFF" }}
          >
            {code}
          </span>
          <p className="mt-1 whitespace-normal break-words text-sm leading-snug text-[#80634e]">{description}</p>
        </div>
      </div>
    </div>
  );
}

function RecipeCard({
  recipe, category, index, onViewRecipe,
}: {
  recipe: { name: string; description: string; image: string; totalTime: string; difficulty: string };
  category: string;
  index: number;
  onViewRecipe: (category: string, index: number) => void;
}) {
  return (
    <div
      className="min-w-[260px] snap-start overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all hover:-translate-y-1 hover:shadow-md sm:min-w-[280px] flex flex-col cursor-pointer"
      onClick={() => onViewRecipe(category, index)}
    >
      <div className="relative w-full h-44 overflow-hidden bg-slate-100">
        <img
          src={recipe.image}
          alt={recipe.name}
          className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
        />
        {recipe.difficulty && (
          <span className="absolute top-2 right-2 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#1B324D] shadow-sm">
            {recipe.difficulty}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 bg-white p-4">
        <h4 className="line-clamp-2 text-lg font-bold leading-snug text-foreground">{recipe.name}</h4>
        <p className="line-clamp-3 flex-1 text-sm leading-relaxed text-muted-foreground">{recipe.description}</p>
        <div className="mt-1 flex items-center gap-3 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden
              className="w-3.5 h-3.5 inline-block shrink-0"
              style={{
                backgroundColor: "#EF6351",
                WebkitMaskImage: `url(${iconTimeImg})`,
                maskImage: `url(${iconTimeImg})`,
                WebkitMaskRepeat: "no-repeat",
                maskRepeat: "no-repeat",
                WebkitMaskSize: "contain",
                maskSize: "contain",
                WebkitMaskPosition: "center",
                maskPosition: "center",
              }}
            />
            {recipe.totalTime}
          </span>
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); onViewRecipe(category, index); }}
          className="mt-1 w-full rounded-full border border-white bg-white px-3 py-2.5 text-base font-bold text-[#7B3A14] transition-colors hover:bg-[#fff1df]"
        >
          View Recipe
        </button>
      </div>
    </div>
  );
}

export default function ProductDetail() {
  const [showAllCoupons, setShowAllCoupons] = useState(false);
  const [, params] = useRoute("/product/:id");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: products, isLoading } = useProducts();
  const search = useSearch();
  const requestedOfferId = new URLSearchParams(search).get("offerId");
  const {
    data: sections = [],
    isLoading: isOfferSectionsLoading,
    isError: isOfferSectionsError,
  } = useQuery<Section[]>({
    queryKey: ["/api/sections"],
    enabled: Boolean(requestedOfferId),
  });
  const {
    data: bulkOffers = [],
    isLoading: isBulkOffersLoading,
    isError: isBulkOffersError,
  } = useBulkOffers(Boolean(requestedOfferId));
  const { addToCart, updateQuantity, updateAddOnQuantity, updatePreorderDeliveryDate, appliedCoupon, setAppliedCoupon, items: cartItems, computeMaxQty } = useCart();
  const { customer, openLoginModal } = useCustomer();
  const [qty, setQty] = useState(1);
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [selectedCuttingMethods, setSelectedCuttingMethods] = useState<string[]>([]);
  const [selectedOfferCuttingOptionId, setSelectedOfferCuttingOptionId] = useState<string | null>(null);
  const [selectedOfferWeightOptionId, setSelectedOfferWeightOptionId] = useState<string | null>(null);
  const [selectedPreorderDateKey, setSelectedPreorderDateKey] = useState("");
  const [preorderCalendarOpen, setPreorderCalendarOpen] = useState(false);
  const recipeScrollRef = useRef<HTMLDivElement>(null);

  const productId = params?.id;
  const requestedSaleOption = new URLSearchParams(search).get("saleOption");
  const showOptions = new URLSearchParams(search).get("showOptions") === "1";
  const preorderRequested = new URLSearchParams(search).get("preorder") === "1";
  const variantOptionsRef = useRef<HTMLDivElement>(null);
  const product = products?.find((p) =>
    p.id === productId &&
    !p.batchExpired &&
    (preorderRequested || isStorefrontProductVisible(p)),
  );
  const offer = requestedOfferId
    ? bulkOffers.find((item) => item.id === requestedOfferId) ?? null
    : null;
  const offerSection = offer
    ? sections.find((section) =>
        section.id === offer.sectionId &&
        section.type === "offer_bulk" &&
        section.isActive !== false,
      ) ?? null
    : null;
  const offerEntry = offer?.items.find((entry) => entry.productId === productId) ?? null;
  const offerContents = (offer?.items ?? []).flatMap((entry) => {
    const includedProduct = products?.find((item) => item.id === entry.productId);
    if (
      !includedProduct ||
      includedProduct.isArchived ||
      includedProduct.batchExpired ||
      !isNormalStorefrontProduct(includedProduct) ||
      !isStorefrontProductVisible(includedProduct)
    ) {
      return [];
    }

    const catalogVariants = includedProduct.weightVariants ?? [];
    const itemPrice = entry.priceOverride ?? includedProduct.price ?? catalogVariants[0]?.price ?? 0;
    const priceOptions = entry.weightOptions?.length
      ? entry.weightOptions.map((option) => ({
          label: option.weight,
          price: entry.isFree
            ? 0
            : option.priceOverride ?? entry.priceOverride ?? catalogVariants[0]?.price ?? includedProduct.price ?? 0,
        }))
      : catalogVariants.length
        ? catalogVariants.map((variant) => ({
            label: variant.label,
            price: entry.isFree ? 0 : entry.priceOverride ?? variant.price,
          }))
        : [{ label: includedProduct.unit ?? "", price: entry.isFree ? 0 : itemPrice }];

    return [{ entry, product: includedProduct, priceOptions }];
  });
  const paidOfferProductNames = offerContents
    .filter(({ entry }) => !entry.isFree)
    .map(({ product: includedProduct }) => includedProduct.name);
  const offerWeightOptions = offerEntry?.weightOptions ?? [];
  const selectedOfferWeightOption: OfferBulkWeightOption | null = offerWeightOptions.find(
    (option) => option.id === selectedOfferWeightOptionId,
  ) ?? null;
  const invalidOfferReference = Boolean(
    requestedOfferId &&
    !isLoading &&
    products !== undefined &&
    !isBulkOffersLoading &&
    !isOfferSectionsLoading &&
    (isBulkOffersError || isOfferSectionsError || !offer || !offerSection || !offerEntry),
  );
  const isWholeFishProduct = Boolean(
    product?.fishInventoryMode === "whole_fish" || product?.wholeFishInventory === true,
  );
  const isPreorderProduct = Boolean(
    product && (preorderRequested || product.preorderMode === "preorder_only"),
  );
  const variants = isPreorderProduct
    ? isWholeFishProduct
      ? product?.preorderWeightVariants ?? product?.weightVariants ?? []
      : canChoosePreorderWeight(product!)
        ? product?.preorderWeightVariants ?? product?.weightVariants ?? []
        : []
    : product?.weightVariants ?? [];
  const sortedVariants = sortProductWeightVariants(variants);
  const selectedVariant = isPreorderProduct && isWholeFishProduct
    ? variants[0]
    : variants[selectedVariantIndex] ?? variants[0];
  const cartProduct = product && selectedVariant
    ? {
        ...asVariantCartProduct(product, selectedVariant),
        ...(isPreorderProduct && isWholeFishProduct ? { unit: "Per fish" } : {}),
      }
    : product;
  const offerCatalogPrice = Number(selectedVariant?.price ?? product?.price ?? 0);
  const offerItemPrice = offerEntry?.priceOverride ?? offerCatalogPrice;
  const offerSelectedWeightPrice = selectedOfferWeightOption?.priceOverride ?? offerItemPrice;
  const offerEffectivePrice = offerEntry?.isFree
    ? 0
    : offerEntry
      ? offerSelectedWeightPrice
      : offerCatalogPrice;
  const selectedOfferCuttingOption: OfferBulkCuttingOption | null = offerEntry
    ? offerEntry.cuttingOptions.find((option) => option.id === selectedOfferCuttingOptionId) ?? null
    : null;
  const offerCuttingFee = selectedOfferCuttingOption?.price ?? 0;
  const displayPrice = offerEntry
    ? offerEffectivePrice + offerCuttingFee
    : Number(selectedVariant?.price ?? product?.price ?? 0);
  const trackedProduct = useRef<string | null>(null);
  useEffect(() => {
    if (!product || (requestedOfferId && (isOfferSectionsLoading || isBulkOffersLoading))) return;
    const key = `${product.id}:${requestedOfferId ?? ""}`;
    if (trackedProduct.current === key) return;
    trackedProduct.current = key;
    trackMeta("ViewContent", { content_ids: [String(product.id)], content_type: "product", value: displayPrice, currency: "INR" });
  }, [product, requestedOfferId, isOfferSectionsLoading, isBulkOffersLoading, displayPrice]);
  const offerCartProduct = cartProduct && offer && offerSection && offerEntry
    ? {
        ...cartProduct,
        id: `${String(cartProduct.id)}::offer::${offer.id}::weight::${selectedOfferWeightOption?.id ?? "item"}::cut::${selectedOfferCuttingOption?.id ?? "none"}`,
        cartBaseId: `${String(cartProduct.id)}::offer::${offer.id}::weight::${selectedOfferWeightOption?.id ?? "item"}::cut::${selectedOfferCuttingOption?.id ?? "none"}`,
        originalId: product?.id,
        offerId: offer.id,
        offerName: offer.name,
        offerSectionId: offerSection.id,
        offerSectionTitle: offerSection.title,
        offerCatalogPrice,
        offerEffectivePrice,
        offerIsFree: offerEntry.isFree,
        offerWeightOptionId: selectedOfferWeightOption?.id ?? null,
        offerWeightOption: selectedOfferWeightOption
          ? {
              id: selectedOfferWeightOption.id,
              weight: selectedOfferWeightOption.weight,
              price: offerEffectivePrice,
              pieces: selectedOfferWeightOption.pieces ?? null,
              serves: selectedOfferWeightOption.serves ?? null,
            }
          : null,
        offerCuttingOptionId: selectedOfferCuttingOption?.id ?? null,
        offerCuttingOption: selectedOfferCuttingOption,
        basePrice: offerEffectivePrice + offerCuttingFee,
        price: offerEffectivePrice + offerCuttingFee,
      } as any
    : cartProduct;
  const hasPaidOfferItemInCart = Boolean(offerSection && cartItems.some((item) =>
    item.offerId === offer?.id &&
    item.offerIsFree !== true &&
    Number(item.offerEffectivePrice ?? item.basePrice ?? item.price) > 0,
  ));
  const availableCuttingMethods = product?.cuttingMethods ?? EMPTY_CUTTING_METHODS;
  const optionScopedProduct = selectedVariant?.saleType === "whole_fish" ||
    selectedVariant?.saleType === "bulk_portion" ||
    product?.fishInventoryMode === "whole_fish" ||
    product?.fishInventoryMode === "bulk_portions" ||
    product?.wholeFishInventory === true;
  const canShowVariantSelector = variants.length > 0 &&
    !(isPreorderProduct && isWholeFishProduct);
  const displayPieces = formatProductMetadataValue(
    selectedOfferWeightOption?.pieces || (optionScopedProduct ? selectedVariant?.pieces : cartProduct?.pieces),
    "Pieces",
  );
  const displayServes = formatProductMetadataValue(
    selectedOfferWeightOption?.serves || (optionScopedProduct ? selectedVariant?.serves : cartProduct?.serves),
    "Serves",
  );
  const cuttingMethodSelected = isValidCuttingMethodSelection(
    selectedCuttingMethods,
    availableCuttingMethods,
  );
  const isUnavailable = product?.status === "unavailable" && !isPreorderProduct;
  const existingPreorderItems = cartItems.filter((item) => item.isPreorderCheckout);
  const liveProductById = new Map((products ?? []).map((item) => [item.id, item]));
  const preorderAvailabilityRules = [
    ...existingPreorderItems.flatMap((item) => {
      if (item.preorderAvailabilityRules?.length) return item.preorderAvailabilityRules;
      const liveProductId = String((item as any).originalId ?? item.cartBaseId ?? item.id);
      const availability = liveProductById.get(liveProductId)?.preorderAvailability ?? item.preorderAvailability;
      return Array.isArray(availability) ? availability : [availability];
    }),
    ...(isPreorderProduct && product ? [product.preorderAvailability] : []),
  ];
  const preorderAvailabilityRulesKey = preorderAvailabilityRules
    .map((rule) => JSON.stringify(rule ?? null))
    .join("|");
  const existingPreorderDateKey = existingPreorderItems[0]?.preorderDeliveryDate ?? "";
  const firstFuturePreorderDateKey = addDaysToDateKey(getIndiaDateKey(), 1);
  const firstEligiblePreorderDateKey = isPreorderProduct
    ? findFirstPreorderDateKey(firstFuturePreorderDateKey, preorderAvailabilityRules)
    : null;
  const isPreorderDateEligible = (dateKey: string) =>
    dateKey >= firstFuturePreorderDateKey &&
    preorderAvailabilityRules.length > 0 &&
    isPreorderDateAvailableForAll(dateKey, preorderAvailabilityRules);

  useEffect(() => {
    if (!isPreorderProduct) {
      setSelectedPreorderDateKey("");
      return;
    }
    setSelectedPreorderDateKey((current) => {
      if (current && isPreorderDateEligible(current)) return current;
      if (existingPreorderDateKey) return existingPreorderDateKey;
      return firstEligiblePreorderDateKey ?? "";
    });
  }, [
    productId,
    isPreorderProduct,
    firstEligiblePreorderDateKey,
    existingPreorderDateKey,
    preorderAvailabilityRulesKey,
  ]);

  // Auto-redirect to home when the product disappears from the list (went out of stock
  // after ordering or due to a background stock poll). Show a toast so the user knows why.
  useEffect(() => {
    if (!isLoading && products !== undefined && !product && productId) {
      toast({
        title: "This item is no longer available",
        description: "You've been redirected to the home screen.",
        variant: "destructive",
      });
      setLocation("/");
    }
  }, [isLoading, products, product, productId, setLocation, toast]);

  useEffect(() => {
    if (!invalidOfferReference) return;
    toast({
      title: isBulkOffersError || isOfferSectionsError
        ? "Could not load this bulk offer"
        : "This bulk-offer product is no longer available",
      description: isBulkOffersError || isOfferSectionsError
        ? "Refresh and try again. You have been redirected to the store."
        : "The offer changed. You have been redirected to the store.",
      variant: "destructive",
    });
    setLocation("/");
  }, [invalidOfferReference, isBulkOffersError, isOfferSectionsError, setLocation, toast]);

  // Inventory cap — same logic as home screen and ComboDetail
  const cartLineId = offerCartProduct
    ? getCartLineId(offerCartProduct.id, selectedCuttingMethods, {
        pieces: offerCartProduct.pieces,
        serves: offerCartProduct.serves,
      })
    : null;
  const cartItem = cartItems.find(i => String(i.id) === cartLineId);
  const currentCartQty = cartItem?.quantity ?? 0;
  const addOnMainProduct = {
    id: product?.id ?? "",
    originalId: product?.id,
    category: product?.category,
    isPreorderCheckout: isPreorderProduct,
  };
  const addOnQuery = useProductAddOns(addOnMainProduct);
  const [selectedAddOnQuantities, setSelectedAddOnQuantities] = useState<Record<string, number>>({});
  const existingAddOnsKey = (cartItem?.addOns ?? [])
    .map((addOn) => `${addOn.addOnProductId}:${addOn.quantity}`)
    .sort()
    .join("|");
  useEffect(() => {
    setSelectedAddOnQuantities(
      Object.fromEntries(
        (cartItem?.addOns ?? []).map((addOn) => [addOn.addOnProductId, addOn.quantity]),
      ),
    );
  }, [cartLineId, existingAddOnsKey]);
  const stockCandidate = cartItem ?? (offerCartProduct
    ? { ...offerCartProduct, quantity: 0, ...(isPreorderProduct ? { isPreorderCheckout: true } : {}) } as any
    : null);
  const totalMax = stockCandidate ? computeMaxQty(stockCandidate) : 0;
  const [offersExpanded, setOffersExpanded] = useState(false);

  // Reset local qty when navigating to a different product
  useEffect(() => {
    setQty(1);
    setSelectedAddOnQuantities({});
    setSelectedVariantIndex(0);
    setSelectedCuttingMethods([]);
    setSelectedOfferCuttingOptionId(null);
    setSelectedOfferWeightOptionId(null);
  }, [productId, requestedOfferId]);

  useEffect(() => {
    setSelectedCuttingMethods((current) =>
      current.filter((method) => availableCuttingMethods.includes(method)),
    );
  }, [availableCuttingMethods, selectedVariantIndex]);

  useEffect(() => {
    if (
      !requestedSaleOption ||
      variants.length === 0 ||
      (isPreorderProduct && isWholeFishProduct)
    ) return;
    const index = variants.findIndex((variant) =>
      getProductVariantKey(variant) === requestedSaleOption ||
      getLegacyProductVariantKey(variant) === requestedSaleOption,
    );
    if (index >= 0) setSelectedVariantIndex(index);
  }, [productId, requestedSaleOption, variants, isPreorderProduct, isWholeFishProduct]);

  useEffect(() => {
    if (!showOptions || isLoading || !canShowVariantSelector) return;
    const timer = window.setTimeout(() => {
      variantOptionsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [productId, showOptions, isLoading, canShowVariantSelector]);

  useEffect(() => {
    if (!cartItem) {
      setQty((current) => Math.min(current, Math.max(1, totalMax)));
    }
  }, [cartItem, totalMax]);

  const { coupons: rawProductCoupons } = useProductCoupons(productId, product?.couponIds ?? []);
  const { data: userCouponUsage = {} } = useQuery<Record<string, { usedCount: number; limit: number; isExhausted: boolean; message: string }>>({
    queryKey: ["/api/coupons/user-usage"],
    enabled: !!customer,
    staleTime: 0,
  });
  const liveCoupons = rawProductCoupons.filter(c => c.visibleOnWebsite !== false && !(!!customer && userCouponUsage[c.code]?.isExhausted));

  const displayPriceUnit = isPreorderProduct && isWholeFishProduct
    ? "Per fish"
    : selectedVariant?.label ?? product?.unit ?? "Inclusive of all taxes.";
  const hasDiscount = !offerEntry && !selectedVariant && product?.originalPrice != null && product?.price != null && product.originalPrice > product.price;
  const effectiveDiscountPct = hasDiscount
    ? Math.round((product!.originalPrice! - product!.price!) / product!.originalPrice! * 100)
    : 0;
  const strikePrice = hasDiscount ? product!.originalPrice! : null;

  const availableProducts = sortAvailableProductsFirst(
    products?.filter((p) => !p.isArchived && p.id !== productId && isNormalStorefrontProduct(p) && isStorefrontProductVisible(p)) ?? [],
  );
  const sameCategory = availableProducts.filter((p) => p.category === product?.category);
  const otherCategory = availableProducts.filter((p) => p.category !== product?.category);
  const recommended = [...sameCategory, ...otherCategory].slice(0, 10);
  const recommendedCards = recommended.map((recommendedProduct) => ({
    key: recommendedProduct.id,
    product: recommendedProduct,
  }));

  if (isLoading || (requestedOfferId && (isBulkOffersLoading || isOfferSectionsLoading)) || invalidOfferReference) {
    return (
      <div className="min-h-screen home-storefront-page">
        <Header
          onSearchSubmit={(q) => setLocation(q ? `/?q=${encodeURIComponent(q)}` : "/")}
          collapsibleMobileSearch
          hideMobileSearch
          compactMobileHeader
        />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-1 lg:grid-cols-2 gap-10">
          <Skeleton className="aspect-square rounded-3xl" />
          <div className="space-y-4">
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>
        <CartDrawer />
      </div>
    );
  }

  if (!product) {
    // The useEffect above will redirect to home. Render a blank screen in the
    // interim so there's no jarring "Product not found." flash behind the cart drawer.
    return <div className="min-h-screen home-storefront-page" />;
  }

  const catKeyword = product.category?.toLowerCase() ?? "seafood";
  const normalizedProductName = product.name.trim().toLowerCase();
  const showCategoryLabel = Boolean(
    product.category?.trim() && product.category.trim().toLowerCase() !== normalizedProductName,
  );
  const showSubCategoryLabel = Boolean(
    product.subCategory?.trim() && product.subCategory.trim().toLowerCase() !== normalizedProductName,
  );
  return (
    <div className="min-h-screen home-storefront-page font-sans">
      <SeoHead
        title={`Buy ${product.name} Online in Mumbai | Fresh & Hygienically Cut`}
        description={`Order ${product.name} online in Mumbai. 100% fresh ${catKeyword}, hygienically cleaned & cut, delivered same-day to your doorstep. Free delivery above ₹500. Order now on Fresh Stock Xchange.`}
        canonical={`/product/${productId}`}
        ogImage={resolveProductImageUrl(product.imageUrl) ?? undefined}
        ogType="product"
        jsonLd={[
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
              { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://freshstockxchange.com/" },
              { "@type": "ListItem", "position": 2, "name": product.category, "item": `https://freshstockxchange.com/category/${encodeURIComponent(product.category)}` },
              { "@type": "ListItem", "position": 3, "name": product.name, "item": `https://freshstockxchange.com/product/${productId}` },
            ],
          },
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": product.name,
            "image": resolveProductImageUrl(product.imageUrl) ?? "https://freshstockxchange.com/og-default.png",
            "description": `Fresh ${product.name}, hygienically cleaned and cut, delivered same-day across Mumbai.`,
            "category": product.category,
              "brand": { "@type": "Brand", "name": "Fresh Stock Xchange" },
            "offers": {
              "@type": "Offer",
              "priceCurrency": "INR",
              "price": String(product.price ?? 0),
              "availability": !isPreorderProduct && product.status === "unavailable"
                ? "https://schema.org/OutOfStock"
                : "https://schema.org/InStock",
              "url": `https://freshstockxchange.com/product/${productId}`,
            },
          },
        ]}
      />
      <Header
        onSearchSubmit={(q) => setLocation(q ? `/?q=${encodeURIComponent(q)}` : "/")}
        collapsibleMobileSearch
        hideMobileSearch
        compactMobileHeader
      />

      <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-8 lg:px-8">

        {/* Back */}
        <button
          onClick={() => setLocation("/")}
          className="mb-5 inline-flex items-center gap-1.5 rounded-full border border-[#e6c7a9] bg-white/95 px-4 py-2 text-sm font-semibold text-[#7B3A14] shadow-sm transition-colors hover:bg-white"
        >
          <ChevronLeft className="w-4 h-4" /> Back to store
        </button>

        {/* ── Main Grid: Image | Details ── */}
        <div className="mb-12 grid grid-cols-1 items-start gap-5 lg:grid-cols-2 lg:gap-8 2xl:gap-10">

          {/* LEFT – Image */}
          <div className="relative lg:sticky lg:top-24">
            <div className="aspect-square overflow-hidden rounded-3xl border border-[#9e5424] bg-white p-2 shadow-[0_10px_30px_rgba(82,39,15,.18)] sm:p-3">
              <img
                src={resolveProductImageUrl(product.imageUrl) || getFallbackImage(product.category)}
                alt={product.name}
                className="h-full w-full rounded-[1.25rem] bg-black object-contain"
              />
            </div>
            {product.status === "limited" && (
              <Badge className="absolute left-5 top-5 rounded-full border border-white bg-white px-3 py-1 font-bold text-[#7B3A14] shadow-md">Limited Stock</Badge>
            )}
            {!isPreorderProduct && product.status === "unavailable" && (
              <Badge className="absolute left-5 top-5 rounded-full border border-white bg-white px-3 py-1 font-bold text-[#7B3A14] shadow-md">Sold Out</Badge>
            )}
          </div>

          {/* RIGHT – Details */}
          <div className="product-details-card flex min-w-0 flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-4 text-foreground shadow-sm sm:gap-5 sm:p-6 lg:p-7">

            {/* Name + category / subcategory */}
            <div>
              {(isPreorderProduct || showCategoryLabel || showSubCategoryLabel) && (
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {isPreorderProduct && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold tracking-wide text-[#7B3A14]" data-testid="badge-preorder">
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                      Preorder
                    </span>
                  )}
                  {showCategoryLabel && (
                    <span
                      className="inline-block rounded-full bg-white px-3 py-1 text-xs font-bold tracking-wide text-[#7B3A14]"
                      data-testid={`badge-category-${product.category}`}
                    >
                      {product.category}
                    </span>
                  )}
                  {showSubCategoryLabel && (
                    <span className="inline-block rounded-full border border-white/40 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-white">
                      {product.subCategory}
                    </span>
                  )}
                </div>
              )}
              <h1 className="break-words font-display text-3xl font-extrabold leading-tight text-white sm:text-4xl lg:text-5xl">{product.name}</h1>
            </div>

            {/* Description */}
            {product.description && (
              <p className="text-base font-medium leading-relaxed text-white/85 sm:text-lg">{product.description}</p>
            )}

            {offer && offerContents.length > 0 && (
              <section
                className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-[#1B324D] sm:p-5"
                aria-labelledby="bulk-offer-contents-heading"
                data-testid="bulk-offer-contents"
              >
                <div className="mb-3">
                  <h2 id="bulk-offer-contents-heading" className="text-base font-bold sm:text-lg">
                    Included in {offer.name}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm">
                    This offer contains the products listed below. Each item has its own offer price.
                  </p>
                </div>
                <div className="divide-y divide-slate-200">
                  {offerContents.map(({ entry, product: includedProduct, priceOptions }, index) => (
                    <div
                      key={`${offer.id}:${entry.productId}:${index}`}
                      className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <img
                        src={resolveProductImageUrl(includedProduct.imageUrl) || getFallbackImage(includedProduct.category)}
                        alt=""
                        className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover sm:h-16 sm:w-16"
                        loading="lazy"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold leading-snug">{includedProduct.name}</h3>
                          {includedProduct.id === productId && (
                            <Badge variant="secondary" className="rounded-full text-[10px]">Current product</Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs font-medium leading-relaxed text-slate-700 sm:text-sm">
                          {entry.isFree
                            ? "Free with a paid product from this offer"
                            : priceOptions.map(({ label, price }) =>
                                `${label ? `${label} · ` : ""}₹${formatStorePrice(price)}`,
                              ).join(" / ")}
                        </p>
                        {entry.isFree && paidOfferProductNames.length > 0 && (
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                            Select with: {paidOfferProductNames.join(", ")}
                          </p>
                        )}
                      </div>
                      {includedProduct.id !== productId && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="shrink-0 rounded-full border-slate-300 bg-white text-[#1B324D]"
                          onClick={() => setLocation(`/product/${includedProduct.id}?offerId=${encodeURIComponent(offer.id)}`)}
                        >
                          View
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {isPreorderProduct && (
              <section className="rounded-2xl border border-white/30 bg-white/10 p-4" aria-labelledby="preorder-date-heading">
                <div className="mb-2 flex items-center gap-2">
                  <CalendarDays className="h-5 w-5 shrink-0 text-white" aria-hidden="true" />
                  <h2 id="preorder-date-heading" className="text-base font-bold text-white sm:text-lg">
                    Choose preorder delivery date
                  </h2>
                </div>
                <p className="mb-3 text-sm font-medium text-white/80">
                  Select a future date allowed for this product. The same date will apply to your preorder cart.
                </p>
                {!firstEligiblePreorderDateKey ? (
                  <p className="rounded-xl bg-white px-3 py-2.5 text-sm font-semibold text-[#7B3A14]" role="alert">
                    There are no available future dates for this product and your current preorder items.
                  </p>
                ) : (
                  <>
                  {existingPreorderDateKey && !isPreorderDateEligible(existingPreorderDateKey) && (
                    <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" role="alert">
                      Your saved preorder date is no longer available. Choose another future date.
                    </p>
                  )}
                  <Popover open={preorderCalendarOpen} onOpenChange={setPreorderCalendarOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-12 w-full justify-between rounded-xl border-2 border-white bg-white px-4 text-left font-bold text-[#7B3A14] hover:bg-[#fff1df]"
                        aria-label="Choose preorder delivery date"
                        data-testid="product-preorder-date"
                      >
                        <span>
                          {selectedPreorderDateKey
                            ? format(calendarDateFromKey(selectedPreorderDateKey), "EEE, dd MMM yyyy")
                            : "Choose a delivery date"}
                        </span>
                        <CalendarDays className="h-5 w-5" aria-hidden="true" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-auto rounded-xl p-0">
                      <Calendar
                        mode="single"
                        selected={selectedPreorderDateKey ? calendarDateFromKey(selectedPreorderDateKey) : undefined}
                        disabled={(date) => !isPreorderDateEligible(calendarDateKey(date))}
                        onSelect={(date) => {
                          if (!date) return;
                          const dateKey = calendarDateKey(date);
                          if (!isPreorderDateEligible(dateKey)) return;
                          setSelectedPreorderDateKey(dateKey);
                          if (currentCartQty > 0) updatePreorderDeliveryDate(dateKey);
                          setPreorderCalendarOpen(false);
                        }}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                  </>
                )}
              </section>
            )}

            {/* Pieces / Serves / Weight — wraps gracefully when text is long */}
            {(displayPieces || displayServes || selectedOfferWeightOption?.weight || product.grossWeight || product.netWeight) && (
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-white/15 bg-white/5 p-3 text-white sm:grid-cols-2">
              {/* Pieces */}
              {displayPieces && <div className="flex min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                <span
                  aria-hidden
                  className="inline-block h-6 w-6 shrink-0 bg-white sm:h-7 sm:w-7"
                  style={{
                    WebkitMaskImage: `url(${piecesIcon})`,
                    maskImage: `url(${piecesIcon})`,
                    WebkitMaskRepeat: "no-repeat",
                    maskRepeat: "no-repeat",
                    WebkitMaskSize: "contain",
                    maskSize: "contain",
                    WebkitMaskPosition: "center",
                    maskPosition: "center",
                  }}
                />
                <span className="text-base font-semibold leading-tight sm:text-lg">
                  Pieces: {displayPieces}
                </span>
              </div>}

              {/* Serves */}
              {displayServes && <div className="flex min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                <span
                  aria-hidden
                  className="inline-block h-6 w-6 shrink-0 bg-white sm:h-7 sm:w-7"
                  style={{
                    WebkitMaskImage: `url(${servesIcon})`,
                    maskImage: `url(${servesIcon})`,
                    WebkitMaskRepeat: "no-repeat",
                    maskRepeat: "no-repeat",
                    WebkitMaskSize: "contain",
                    maskSize: "contain",
                    WebkitMaskPosition: "center",
                    maskPosition: "center",
                  }}
                />
                <span className="text-base font-semibold leading-tight sm:text-lg">
                  Serves: {displayServes}
                </span>
              </div>}

              {/* Weight */}
              {(selectedOfferWeightOption?.weight || product.grossWeight || product.netWeight) && (
                <div className="flex min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                  <span
                    aria-hidden
                    className="inline-block h-6 w-6 shrink-0 bg-white sm:h-7 sm:w-7"
                    style={{
                      WebkitMaskImage: `url(${weighScaleIcon})`,
                      maskImage: `url(${weighScaleIcon})`,
                      WebkitMaskRepeat: "no-repeat",
                      maskRepeat: "no-repeat",
                      WebkitMaskSize: "contain",
                      maskSize: "contain",
                      WebkitMaskPosition: "center",
                      maskPosition: "center",
                    }}
                  />
                  <div className="flex min-w-0 flex-row flex-wrap items-baseline gap-x-1 leading-tight text-base font-semibold sm:text-lg">
                    {selectedOfferWeightOption?.weight ? (
                      <span className="whitespace-nowrap">{selectedOfferWeightOption.weight}</span>
                    ) : (
                      <>
                        {product.grossWeight && (
                          <span className="whitespace-nowrap">
                            {formatProductWeight(product.grossWeight, "gross")}
                          </span>
                        )}
                        {product.grossWeight && product.netWeight && (
                          <span className="font-normal opacity-50">/</span>
                        )}
                        {product.netWeight && (
                          <span className="whitespace-nowrap">
                            {formatProductWeight(product.netWeight, "net")}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
            )}

            {offerEntry && offerWeightOptions.length > 0 && (
              <div className="scroll-mt-24">
                <label
                  htmlFor="offer-weight-option-select"
                  className="mb-2 block text-lg font-bold text-[#1B324D] sm:text-xl"
                >
                  Choose an offer weight
                </label>
                <Select
                  value={selectedOfferWeightOptionId ?? "__offer-item-price__"}
                  onValueChange={(value) => {
                    setSelectedOfferWeightOptionId(
                      value === "__offer-item-price__" ? null : value,
                    );
                    setQty(1);
                  }}
                >
                  <SelectTrigger
                    id="offer-weight-option-select"
                    data-testid="select-offer-weight-option"
                    aria-label={`Choose an offer weight for ${product.name}`}
                    className="h-12 w-full rounded-xl border border-[#CBD5E1] bg-[#F3F6FA] px-3 pr-10 text-sm font-bold text-[#1B324D] outline-none transition focus:border-[#1B324D] focus:ring-2 focus:ring-[#1B324D]/20 sm:text-base"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent
                    className="border-slate-200 bg-white text-[#1B324D] shadow-lg"
                    viewportClassName="h-auto max-h-[180px] overflow-y-auto"
                  >
                    <SelectItem value="__offer-item-price__">
                      Product offer price · {offerEntry.isFree ? "Free" : `₹${formatStorePrice(offerItemPrice)}`}
                    </SelectItem>
                    {offerWeightOptions.map((option) => {
                      const optionPrice = offerEntry.isFree
                        ? 0
                        : option.priceOverride ?? offerItemPrice;
                      const metadata = [
                        option.pieces?.trim() ? `Pieces: ${option.pieces.trim()}` : "",
                        option.serves?.trim() ? option.serves.trim() : "",
                      ].filter(Boolean).join(" · ");
                      return (
                        <SelectItem key={option.id} value={option.id}>
                          {option.weight} · {offerEntry.isFree ? "Free" : `₹${formatStorePrice(optionPrice)}`}
                          {metadata ? ` · ${metadata}` : ""}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-[#80634e]">
                  {selectedOfferWeightOption
                    ? `Selected: ${selectedOfferWeightOption.weight}`
                    : "No weight selected; the product offer price applies."}
                </p>
              </div>
            )}

            {canShowVariantSelector && (
              <div ref={variantOptionsRef} id="product-variants" className="scroll-mt-24">
                <label
                  htmlFor="product-option-select"
                  className="mb-2 block text-lg font-bold text-[#1B324D] sm:text-xl"
                >
                  Choose an option
                </label>
                <Select
                  value={String(selectedVariantIndex)}
                  onValueChange={(value) => {
                    setSelectedVariantIndex(Number(value));
                    setQty(1);
                  }}
                >
                  <SelectTrigger
                    id="product-option-select"
                    data-testid="select-product-option"
                    aria-label={`Choose an option for ${product.name}`}
                    className="h-12 w-full rounded-xl border border-[#CBD5E1] bg-[#F3F6FA] px-3 pr-10 text-sm font-bold text-[#1B324D] outline-none transition focus:border-[#1B324D] focus:ring-2 focus:ring-[#1B324D]/20 sm:text-base"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent
                    className="border-slate-200 bg-white text-[#1B324D] shadow-lg"
                    viewportClassName="h-auto max-h-[136px] overflow-y-auto"
                  >
                    {sortedVariants.map((variant) => {
                      const originalIndex = variants.indexOf(variant);
                      return (
                      <SelectItem key={variant.batchId ?? `${variant.weightKg}-${variant.minWeightKg ?? ""}-${variant.maxWeightKg ?? ""}-${originalIndex}`} value={String(originalIndex)}>
                        {variant.label}
                        {variant.averageWeightLabel ? ` (avg ${variant.averageWeightLabel})` : ""}
                        {" · "}
                        {offerEntry?.isFree
                          ? "Free"
                          : `₹${formatStorePrice(selectedOfferWeightOption?.priceOverride ?? offerEntry?.priceOverride ?? variant.price)}`}
                      </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            )}

            <CuttingMethodSelector
              methods={availableCuttingMethods}
              selectedMethods={selectedCuttingMethods}
              onChange={setSelectedCuttingMethods}
              variant="product"
            />

            {offerEntry && offerEntry.cuttingOptions.length > 0 && (
              <fieldset className="rounded-2xl border border-white/25 bg-white/80 px-4 py-4 shadow-sm">
                <legend className="px-1 text-base font-bold text-[#1B324D] sm:text-lg">
                  Offer|Bulk cutting option
                </legend>
                <p className="mb-3 text-xs text-[#64748b]">Optional. Choose at most one.</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
                    <input
                      type="radio"
                      name={`offer-cutting-${offerSection?.id}-${productId}`}
                      checked={!selectedOfferCuttingOptionId}
                      onChange={() => setSelectedOfferCuttingOptionId(null)}
                      aria-label="No Offer|Bulk cutting option"
                    />
                    <span>No extra cutting</span>
                  </label>
                  {offerEntry.cuttingOptions.map((option) => (
                    <label
                      key={option.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      <input
                        type="radio"
                        name={`offer-cutting-${offerSection?.id}-${productId}`}
                        value={option.id}
                        checked={selectedOfferCuttingOptionId === option.id}
                        onChange={() => setSelectedOfferCuttingOptionId(option.id)}
                        aria-label={`${option.name}${option.price > 0 ? `, extra ₹${formatStorePrice(option.price)}` : ""}`}
                      />
                      <span className="min-w-0 flex-1">{option.name}</span>
                      <span className="shrink-0 text-xs font-semibold text-[#64748b]">
                        {option.price > 0 ? `+₹${formatStorePrice(option.price)}` : "No extra charge"}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {/* Price */}
            <div className="rounded-2xl border border-white/25 bg-white px-5 py-4 shadow-sm">
              <div className="mb-1 flex flex-wrap items-end gap-x-3 gap-y-1">
                <span className="text-4xl font-extrabold leading-none text-[#7B3A14] sm:text-5xl">
                  {offerEntry?.isFree ? "Free" : `₹${formatStorePrice(displayPrice)}`}
                </span>
                {offerEntry?.isFree && offerCuttingFee > 0 && (
                  <span className="mb-0.5 text-sm font-semibold text-[#80634e]">
                    + ₹{formatStorePrice(offerCuttingFee)} cutting
                  </span>
                )}
                {strikePrice && <span className="mb-0.5 text-lg font-medium text-[#80634e] line-through">₹{strikePrice}</span>}
                {effectiveDiscountPct > 0 && <span className="mb-0.5 rounded-full bg-[#fff1df] px-3 py-1.5 text-sm font-bold text-[#a84d12]">{effectiveDiscountPct}% off</span>}
              </div>
              <p className="text-sm font-semibold text-[#80634e] sm:text-base">
                {offerEntry?.isFree ? "Free product price" : displayPriceUnit}
                {(selectedVariant || product.unit) ? " · Inclusive of all taxes." : ""}
              </p>
              {selectedOfferCuttingOption && (
                <p className="mt-1 text-xs font-medium text-[#80634e]">
                  {selectedOfferCuttingOption.name}: +₹{formatStorePrice(selectedOfferCuttingOption.price)} per item
                </p>
              )}
            </div>

            {offerEntry?.isFree && !hasPaidOfferItemInCart && (
              <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900" role="status">
                Add a paid product from {offer?.name ?? "this bulk offer"} first to select this free item.
              </p>
            )}

            {addOnQuery.isEligible && (
              <ProductAddOnSelector
                products={addOnQuery.products}
                isReady={addOnQuery.isReady}
                isLoading={addOnQuery.isLoading}
                error={addOnQuery.error}
                onRetry={() => { void addOnQuery.retry(); }}
                quantities={selectedAddOnQuantities}
                onQuantityChange={(addOnId, quantity) => {
                  setSelectedAddOnQuantities((current) => {
                    const next = { ...current };
                    if (quantity > 0) next[addOnId] = quantity;
                    else delete next[addOnId];
                    return next;
                  });
                }}
              />
            )}

            {/* Qty + Add to Cart */}
            {(() => {
              const isInCart = currentCartQty > 0;
              const selectedAddOnTotal = addOnQuery.products.reduce(
                (sum, addOn) =>
                  sum + Number(addOn.price) * (selectedAddOnQuantities[String(addOn.id)] ?? 0),
                0,
              );
              const lineTotal =
                displayPrice * (isInCart ? currentCartQty : qty) + selectedAddOnTotal;
              // When in cart, the displayed qty IS the cart qty (real-time synced).
              // When not in cart, use local qty state.
              const displayQty = isInCart ? currentCartQty : qty;

              return (
                <div className="flex flex-col items-stretch gap-3 min-[420px]:flex-row min-[420px]:items-center sm:gap-4">
                  <div className="flex w-full max-w-[148px] shrink-0 items-center justify-between overflow-hidden rounded-full border border-white/60 bg-white text-[#7B3A14] shadow-sm">
                    <button
                      onClick={() => {
                        if (isInCart) {
                          updateQuantity(cartItem!.id, currentCartQty - 1);
                        } else {
                          setQty(q => Math.max(1, q - 1));
                        }
                      }}
                      aria-label="Decrease quantity"
                      className="flex h-11 w-10 items-center justify-center transition-colors hover:bg-[#fff1df]"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-9 text-center text-base font-bold">{displayQty}</span>
                    <button
                      onClick={() => {
                        if (isInCart) {
                          updateQuantity(cartItem!.id, currentCartQty + 1);
                        } else {
                          setQty(q => Math.min(q + 1, totalMax));
                        }
                      }}
                      disabled={displayQty >= totalMax}
                      aria-label="Increase quantity"
                      className="flex h-11 w-10 items-center justify-center transition-colors hover:bg-[#fff1df] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <Button
                    onClick={() => {
                      if (!customer && !TEMPORARY_GUEST_CHECKOUT_ENABLED) { openLoginModal(); return; }
                      if (!cuttingMethodSelected) {
                        toast({
                          title: "Choose a cutting method",
                          description: "Select one option before adding this product to your cart.",
                          variant: "destructive",
                        });
                        return;
                      }
                      if (offerEntry?.isFree && !hasPaidOfferItemInCart) {
                        toast({
                          title: "Add a paid bulk-offer product first",
                          description: "A free item is available only with a paid product from the same offer.",
                          variant: "destructive",
                        });
                        return;
                      }
                       if (isPreorderProduct) {
                         if (!selectedPreorderDateKey || !isPreorderDateEligible(selectedPreorderDateKey)) {
                           toast({
                             title: "Choose an available preorder date",
                             description: "Select a future delivery date that works for every preorder item in your cart.",
                             variant: "destructive",
                           });
                           return;
                         }
                         updatePreorderDeliveryDate(selectedPreorderDateKey);
                       }
                       const selectedAddOns = addOnQuery.products
                         .filter((addOn) => selectedAddOnQuantities[String(addOn.id)] > 0)
                         .map((addOn) => ({
                           addOn,
                           quantity: selectedAddOnQuantities[String(addOn.id)],
                         }));
                       const toCartAddOn = (addOn: AddOnProduct) => ({
                         addOnProductId: String(addOn.id),
                         isAddOn: true as const,
                         name: addOn.name,
                         price: Number(addOn.price),
                         unit: addOn.unit ?? addOn.weight ?? null,
                         weight: addOn.weight ?? null,
                         description: addOn.description ?? null,
                         imageUrl: addOn.imageUrl ?? null,
                       });
                        if (isInCart && addOnQuery.isEligible) {
                         if (!addOnQuery.isReady || addOnQuery.isError || addOnQuery.isLoading) return;
                         (cartItem?.addOns ?? []).forEach((addOn) => {
                           updateAddOnQuantity(cartItem!.id, {
                             addOnProductId: addOn.addOnProductId,
                             isAddOn: true,
                             name: addOn.name,
                             price: addOn.price,
                             unit: addOn.unit ?? null,
                             weight: addOn.weight ?? null,
                             description: addOn.description ?? null,
                             imageUrl: addOn.imageUrl ?? null,
                           }, 0);
                         });
                         selectedAddOns.forEach(({ addOn, quantity }) => {
                           updateAddOnQuantity(cartItem!.id, toCartAddOn(addOn), quantity);
                         });
                         toast({ title: "Extras updated", description: "Your choices are saved with this item." });
                        } else if (!isInCart) {
                         addToCart(
                            {
                              ...offerCartProduct!,
                             selectedCuttingMethods,
                              addOns: selectedAddOns.map(({ addOn, quantity }) => ({
                                ...toCartAddOn(addOn),
                                quantity,
                              })),
                             isPreorderCheckout:
                                isPreorderProduct,
                              preorderDeliveryDate: isPreorderProduct ? selectedPreorderDateKey : null,
                           } as any,
                           qty,
                           true,
                         );
                      }
                    }}
                    disabled={
                      isUnavailable ||
                      (!isInCart && totalMax <= 0) ||
                      (!isInCart && !cuttingMethodSelected) ||
                      (!isInCart && addOnQuery.isEligible && addOnQuery.isLoading) ||
                      (isInCart && !addOnQuery.isEligible) ||
                      (offerEntry?.isFree && !hasPaidOfferItemInCart) ||
                      (isInCart && (!addOnQuery.isReady || addOnQuery.isError || addOnQuery.isLoading)) ||
                      (isPreorderProduct && (!selectedPreorderDateKey || !isPreorderDateEligible(selectedPreorderDateKey)))
                    }
                    className="h-auto min-h-12 w-full min-w-0 flex-1 whitespace-normal rounded-full bg-white px-4 py-2.5 text-center text-base font-bold leading-tight text-[#7B3A14] shadow-md transition hover:bg-[#fff1df] sm:text-lg"
                  >
                    {isUnavailable
                      ? "Out of Stock"
                       : isInCart
                        ? addOnQuery.isEligible
                          ? `Save Extras — ₹${formatStorePrice(lineTotal)}`
                          : `In Cart — ₹${formatStorePrice(displayPrice * currentCartQty)}`
                       : `Add ${qty} to Cart — ₹${formatStorePrice(lineTotal)}`}
                  </Button>
                </div>
              );
            })()}

            {/* Available Offers — collapsible (matches Order Summary styling) */}
            {liveCoupons.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-[#e6c7a9] bg-white shadow-sm">
                <div
                  className="flex w-full items-center gap-2.5 bg-[#fff5e9] px-4 py-3.5"
                  data-testid="header-offers"
                >
                  <span
                    aria-hidden
                    className="w-5 h-5 shrink-0 inline-block"
                    style={{
                      backgroundColor: "#C8651B",
                      WebkitMaskImage: `url(${giftCardIconImg})`,
                      maskImage: `url(${giftCardIconImg})`,
                      WebkitMaskRepeat: "no-repeat",
                      maskRepeat: "no-repeat",
                      WebkitMaskSize: "contain",
                      maskSize: "contain",
                      WebkitMaskPosition: "center",
                      maskPosition: "center",
                    }}
                  />
                  <div className="flex-1 text-left min-w-0">
                    <span className="text-base font-bold text-[#542813]">
                      Offers Available
                    </span>
                  </div>
                </div>

                <div className="flex flex-col divide-y divide-[#f0dfcf] border-t border-[#f0dfcf]">
                  {(showAllCoupons ? liveCoupons : liveCoupons.slice(0, 3)).map((c) => (
                    <CouponCard
                      key={c.id}
                      code={c.code}
                      description={c.description}
                      color={c.color}
                      isApplied={appliedCoupon?.code === c.code}
                      onApply={() => setAppliedCoupon(appliedCoupon?.code === c.code ? null : c)}
                    />
                  ))}
                  {liveCoupons.length > 3 && (
                    <button
                      onClick={() => setShowAllCoupons(v => !v)}
                      className="w-full py-3 text-sm font-bold text-center text-[#a84d12] transition-colors hover:bg-[#fffaf4]"
                    >
                      {showAllCoupons ? "View Less" : `View ${liveCoupons.length - 3} More Offer${liveCoupons.length - 3 > 1 ? "s" : ""}`}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Explore New Recipes — only shown when the admin has added recipes to this product ── */}
        {product.recipes && product.recipes.length > 0 && (
          <section className="mb-12">
            <div className="mb-5 flex justify-center">
              <div className="inline-flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#7B3A14] text-white shadow-sm">
                  <ChefHat className="h-5 w-5" />
                </span>
                <h2 className="font-display text-2xl font-bold text-[#542813] sm:text-3xl">Explore New Recipes</h2>
              </div>
            </div>
            <div className="relative">
              <div ref={recipeScrollRef} className="flex gap-4 overflow-x-auto pb-4 scrollbar-hide snap-x">
                {product.recipes.map((r, idx) => (
                  <div
                    key={idx}
                    className="min-w-[260px] snap-start overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all hover:-translate-y-1 hover:shadow-md sm:min-w-[280px] flex flex-col cursor-pointer"
                    onClick={() => setLocation(`/recipe/product/${product.id}/${idx}`)}
                  >
                    <div className="relative flex h-44 w-full items-center justify-center overflow-hidden bg-slate-100">
                      {r.image ? (
                        <img src={r.image} alt={r.title} className="w-full h-full object-cover transition-transform duration-500 hover:scale-105" />
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-muted-foreground/50">
                          <ChefHat className="w-10 h-10" />
                        </div>
                      )}
                      {r.difficulty && (
                        <span className="absolute right-2 top-2 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#1B324D] shadow-sm">
                          {r.difficulty}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-2 bg-white p-4">
                      <h4 className="line-clamp-2 text-lg font-bold leading-snug text-foreground">{r.title}</h4>
                      <p className="line-clamp-3 flex-1 text-sm leading-relaxed text-muted-foreground">{r.description}</p>
                      <div className="mt-1 flex items-center gap-3 text-sm text-muted-foreground">
                        {r.totalTime && (
                          <span className="inline-flex items-center gap-1">
                            <span
                              aria-hidden
                              className="w-3.5 h-3.5 inline-block shrink-0"
                              style={{
                                backgroundColor: "#EF6351",
                                WebkitMaskImage: `url(${iconTimeImg})`,
                                maskImage: `url(${iconTimeImg})`,
                                WebkitMaskRepeat: "no-repeat",
                                maskRepeat: "no-repeat",
                                WebkitMaskSize: "contain",
                                maskSize: "contain",
                                WebkitMaskPosition: "center",
                                maskPosition: "center",
                              }}
                            />
                            {r.totalTime}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); setLocation(`/recipe/product/${product.id}/${idx}`); }}
                        className="mt-1 w-full rounded-full border border-white bg-white px-3 py-2.5 text-base font-bold text-[#7B3A14] transition-colors hover:bg-[#fff1df]"
                      >
                        View Recipe
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ── Similar Products ── */}
        {recommended.length > 0 && (
          <section className="mb-12">
            <div className="mb-5 flex justify-center">
              <h2 className="font-display text-center text-2xl font-bold text-[#542813] sm:text-3xl">Fresh Picks for You</h2>
            </div>
            <div className="grid grid-cols-2 items-start gap-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
              {recommendedCards.map((card) => (
                <div key={card.key} className="min-w-0">
                  <ProductCard
                    product={card.product}
                    brandText
                  />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <CartDrawer />
      <Footer />
    </div>
  );
}
