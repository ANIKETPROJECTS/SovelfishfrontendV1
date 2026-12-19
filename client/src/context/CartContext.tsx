import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo, ReactNode } from "react";
import type {
  OfferBulkCuttingOption,
  OfferBulkWeightOptionSnapshot,
  Product,
  Coupon,
} from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { useCustomer } from "@/context/CustomerContext";
import { useProducts } from "@/hooks/use-products";
import { useHub } from "@/context/HubContext";
import { useCityArea } from "@/context/CityAreaContext";
import { getCartLineId, normalizeCuttingMethods } from "@shared/cuttingMethods";
import { isPreorderDateAvailableForAll } from "@shared/preorderAvailability";
import { addDaysToDateKey, getIndiaDateKey } from "@shared/nextDayDelivery";
import { TEMPORARY_GUEST_CHECKOUT_ENABLED } from "@shared/temporaryGuestCheckout";
import { trackMeta } from "@/lib/metaTracking";

export interface ComboInclude {
  productId: string;
  label?: string;
  quantity: number;
  availableQty: number | null;
  cuttingMethods?: string[];
  availableCuttingMethods?: string[];
}

export interface CartAddOn {
  addOnProductId: string;
  name: string;
  price: number;
  quantity: number;
  isAddOn?: true;
  weight?: string | null;
  unit?: string | null;
  description?: string | null;
  imageUrl?: string | null;
}

export interface CartItem extends Omit<Product, 'id'> {
  id: string | number;
  quantity: number;
  instruction?: string;
  /** Replit-only storefront fixture; never valid for order creation. */
  isPreviewOnly?: boolean;
  /** True when this item was added from the dedicated preorder storefront area. */
  isPreorderCheckout?: boolean;
  /** Shared India-calendar delivery date chosen for the preorder cart. */
  preorderDeliveryDate?: string | null;
  preorderAvailabilityRules?: unknown[];
  isCombo?: boolean;
  originalId?: string;
  weightKgPerUnit?: number;
  weightMinKgPerUnit?: number;
  weightMaxKgPerUnit?: number;
  fishBatchId?: string;
  fishWeightKg?: number;
  fishBatchAvailableQty?: number;
  bulkOptionId?: string;
  batchNumber?: string | null;
  inventoryBatchId?: string | null;
  comboImages?: string[];
  comboCategories?: string[];
  comboIncludes?: ComboInclude[];
  basePrice?: number | null;
  cityArea?: string | null;
  cityAreaCharge?: number | null;
  cartBaseId?: string;
  availableCuttingMethods?: string[];
  offerId?: string | null;
  offerName?: string | null;
  offerSectionId?: string | null;
  offerSectionTitle?: string | null;
  offerCatalogPrice?: number | null;
  offerEffectivePrice?: number | null;
  offerIsFree?: boolean;
  offerWeightOptionId?: string | null;
  offerWeightOption?: OfferBulkWeightOptionSnapshot | null;
  offerCuttingOptionId?: string | null;
  offerCuttingOption?: OfferBulkCuttingOption | null;
  addOns?: CartAddOn[];
}

interface CartContextType {
  items: CartItem[];
  addToCart: (product: Product | CartItem, quantity?: number, openCart?: boolean) => void;
  removeFromCart: (productId: string | number) => void;
  updateQuantity: (productId: string | number, quantity: number) => void;
  updateInstruction: (productId: string | number, instruction: string) => void;
  updateCuttingMethods: (productId: string | number, methods: string[]) => void;
  updateAddOnQuantity: (productId: string | number, addOn: Omit<CartAddOn, "quantity">, quantity: number) => void;
  updatePreorderDeliveryDate: (dateKey: string) => void;
  nextDayDeliverySelected: boolean;
  setNextDayDeliverySelected: (selected: boolean) => void;
  clearCart: () => void;
  totalItems: number;
  totalPrice: number;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  appliedCoupon: Coupon | null;
  setAppliedCoupon: (c: Coupon | null) => void;
  discountAmount: number;
  computeMaxQty: (item: CartItem) => number;
}

const CartContext = createContext<CartContextType | null>(null);

// ── Inventory helpers ────────────────────────────────────────────────────────

/**
 * Returns how many MORE units of `item` can be added to the cart,
 * based on available stock and cross-product constraints from combos.
 *
 * For individual products:
 *   max = availableQty - units already consumed by combos (and by itself already in cart)
 *
 * For combos:
 *   max = min over each included product X of:
 *     floor( (stock_X - units_X_consumed_by_all_OTHER_cart_items) / combo_uses_X_per_unit )
 *   minus however many of THIS combo are already in the cart.
 */
function getCurrentAvailableQty(
  productId: string,
  fallback: number | null,
  liveStockByProductId: ReadonlyMap<string, number | null>,
  liveProductsLoaded: boolean,
): number | null {
  if (liveStockByProductId.has(productId)) {
    return liveStockByProductId.get(productId) ?? null;
  }
  return liveProductsLoaded ? 0 : fallback;
}

function sameCartItem(left: CartItem, right: CartItem): boolean {
  return String(left.id) === String(right.id);
}

function getCartProductId(item: CartItem): string {
  return item.originalId ?? item.cartBaseId ?? String(item.id).split("::cutting::")[0];
}

function calcMaxQty(
  item: CartItem,
  allItems: CartItem[],
  liveStockByProductId: ReadonlyMap<string, number | null>,
  liveProductsLoaded: boolean,
): number {
  if (item.isPreviewOnly) return 999;
  if (item.isPreorderCheckout) return 999;

  if (item.isCombo) {
    // ── Combo with full per-product data ──────────────────────────────────
    if (item.comboIncludes && item.comboIncludes.length > 0) {
      let minAllowed = Infinity;

      for (const inc of item.comboIncludes) {
        const stock = getCurrentAvailableQty(
          String(inc.productId),
          inc.availableQty,
          liveStockByProductId,
          liveProductsLoaded,
        );
        if (stock === null) continue;

        // Units of this ingredient consumed by OTHER cart items (not self)
        const consumedByOthers = allItems.reduce((total, ci) => {
          if (sameCartItem(ci, item)) return total; // skip self
          // Individual product matching this ingredient
          if (!ci.isCombo && getCartProductId(ci) === String(inc.productId)) {
            return total + ci.quantity * (ci.weightKgPerUnit ?? 1);
          }
          // Another combo that also uses this ingredient
          if (ci.isCombo && ci.comboIncludes) {
            const found = ci.comboIncludes.find((x) => String(x.productId) === String(inc.productId));
            if (found) return total + ci.quantity * found.quantity;
          }
          return total;
        }, 0);

        const perUnit = inc.quantity || 1; // default 1 if field missing in DB
        const remaining = stock - consumedByOthers;
        const maxForThisIngredient = Math.floor(remaining / perUnit);
        minAllowed = Math.min(minAllowed, Math.max(0, maxForThisIngredient));
      }

      // minAllowed = total combo units allowed in cart (including already-there quantity)
      return minAllowed === Infinity ? 999 : minAllowed;
    }

    // ── Combo without per-product data (fallback: use pre-computed availableQty min) ──
    const stock = item.availableQty;
    if (stock === null) return 999;
    return Math.max(0, stock);

  } else {
    // ── Individual product ────────────────────────────────────────────────
    const productId = getCartProductId(item);
    const stock = getCurrentAvailableQty(
      productId,
      item.availableQty,
      liveStockByProductId,
      liveProductsLoaded,
    );
    if (stock === null) return 999;
    // Inventory is shared by all portion sizes of a weighted product.
    const consumedByOthers = allItems.reduce((total, ci) => {
      if (sameCartItem(ci, item)) return total; // skip self
      if (!ci.isCombo && getCartProductId(ci) === productId) {
        return total + ci.quantity * (ci.weightKgPerUnit ?? 1);
      }
      if (ci.isCombo && ci.comboIncludes) {
        const found = ci.comboIncludes.find((x) => String(x.productId) === productId);
        if (found) return total + ci.quantity * found.quantity;
      }
      return total;
    }, 0);

    const stockPerUnit = Number(item.weightKgPerUnit ?? 1);
    if (!Number.isFinite(stockPerUnit) || stockPerUnit <= 0) return 0;
    const totalStockAllowance = Math.max(0, Math.floor((stock - consumedByOthers) / stockPerUnit));
    if (!item.fishBatchId || !Number.isFinite(item.fishBatchAvailableQty)) {
      return totalStockAllowance;
    }
    const sameBatchAlreadyInCart = allItems.reduce((total, ci) => {
      if (sameCartItem(ci, item)) return total;
      if (
        !ci.isCombo &&
        getCartProductId(ci) === productId &&
        ci.fishBatchId === item.fishBatchId
      ) {
        return total + ci.quantity;
      }
      return total;
    }, 0);
    const batchAllowance = Math.max(
      0,
      Math.floor(Number(item.fishBatchAvailableQty) - sameBatchAlreadyInCart),
    );
    return Math.min(totalStockAllowance, batchAllowance);
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [nextDayDeliverySelected, setNextDayDeliverySelected] = useState(false);
  const [cartHydratedForKey, setCartHydratedForKey] = useState<string | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const { toast } = useToast();
  const { customer, isLoading: customerLoading, openLoginModal } = useCustomer();
  const { isLocationSelected, isHubReady, selectedSubHub, openPicker } = useHub();
  const { selectedCityArea } = useCityArea();
  const { data: liveProducts, isSuccess: liveProductsLoaded } = useProducts();
  const cartIdentity = customer?.id ?? (
    TEMPORARY_GUEST_CHECKOUT_ENABLED ? "guest" : null
  );
  const cartStorageKey = cartIdentity && isLocationSelected && selectedSubHub?.id
    ? `ftw-cart-v1:${cartIdentity}:${selectedSubHub.id}`
    : null;

  useEffect(() => {
    if (customerLoading || !isHubReady) return;
    if (!cartStorageKey) {
      setItems([]);
      setCartHydratedForKey(null);
      return;
    }

    try {
      const saved = sessionStorage.getItem(cartStorageKey);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      const restored = Array.isArray(parsed)
        ? parsed.filter((item: any) =>
            item &&
            typeof item === "object" &&
            (typeof item.id === "string" || typeof item.id === "number") &&
            Number.isInteger(Number(item.quantity)) &&
            Number(item.quantity) > 0 &&
            item.isPreviewOnly !== true,
          ) as CartItem[]
        : [];
      setItems(restored);
      setNextDayDeliverySelected(
        sessionStorage.getItem(`${cartStorageKey}:delivery-schedule`) === "next-day",
      );
    } catch {
      setItems([]);
      setNextDayDeliverySelected(false);
    }
    setCartHydratedForKey(cartStorageKey);
  }, [customerLoading, isHubReady, cartStorageKey]);

  useEffect(() => {
    if (!cartStorageKey || cartHydratedForKey !== cartStorageKey) return;
    try {
      sessionStorage.setItem(
        cartStorageKey,
        JSON.stringify(items.filter((item) => !item.isPreviewOnly)),
      );
    } catch {
      // Storage can be unavailable in private browsing; the in-memory cart remains usable.
    }
  }, [items, cartStorageKey, cartHydratedForKey]);
  useEffect(() => {
    if (!cartStorageKey || cartHydratedForKey !== cartStorageKey) return;
    try {
      sessionStorage.setItem(
        `${cartStorageKey}:delivery-schedule`,
        nextDayDeliverySelected ? "next-day" : "same-day",
      );
    } catch {
      // Keep the in-memory selection if session storage is unavailable.
    }
  }, [nextDayDeliverySelected, cartStorageKey, cartHydratedForKey]);
  useEffect(() => {
    if (
      cartStorageKey &&
      cartHydratedForKey === cartStorageKey &&
      items.length === 0 &&
      nextDayDeliverySelected
    ) {
      setNextDayDeliverySelected(false);
    }
  }, [items.length, nextDayDeliverySelected, cartStorageKey, cartHydratedForKey]);
  const liveStockByProductId = useMemo(
    () => new Map((liveProducts ?? []).map((product) => [String(product.id), product.availableQty])),
    [liveProducts],
  );
  const pricedItems = useMemo(() => items.map((item) => {
    const basePrice = item.offerId
      ? Number(item.offerEffectivePrice ?? 0) + Number(item.offerCuttingOption?.price ?? 0)
      : item.basePrice ?? item.price;
    return {
      ...item,
      basePrice,
      price: basePrice,
      cityArea: selectedCityArea?.name ?? null,
      cityAreaCharge: 0,
    };
  }), [items, selectedCityArea]);
  // Track IDs already notified so we only toast once per expiry event
  const notifiedExpiredIds = useRef<Set<string>>(new Set());

  const addToCart = (product: Product | CartItem, quantity = 1, openCart = false) => {
    const isPreviewOnly = import.meta.env.DEV && (product as CartItem).isPreviewOnly === true;
    if (!isPreviewOnly && cartStorageKey && cartHydratedForKey !== cartStorageKey) {
      toast({ title: "Loading your cart", description: "Please try again in a moment." });
      return;
    }
    if (!isPreviewOnly && !customer && !TEMPORARY_GUEST_CHECKOUT_ENABLED) {
      openLoginModal();
      return;
    }
    if (!isPreviewOnly && !isLocationSelected) {
      openPicker();
      return;
    }
    if (
      (product as CartItem).offerIsFree === true &&
      !items.some((item) =>
        item.offerId === (product as CartItem).offerId &&
        item.offerIsFree !== true &&
        Number(item.offerEffectivePrice ?? item.basePrice ?? item.price) > 0,
      )
    ) {
      toast({
        title: "Add a paid bulk-offer product first",
        description: "A free item is available only with a paid product from the same offer.",
        variant: "destructive",
      });
      return;
    }

    const cartBaseId = String((product as CartItem).cartBaseId ?? product.id);
    const availableCuttingMethods = normalizeCuttingMethods(
      (product as CartItem).availableCuttingMethods ?? product.cuttingMethods,
    );
    const selectedCuttingMethods = normalizeCuttingMethods(
      (product as CartItem).selectedCuttingMethods,
    ).filter((method) => availableCuttingMethods.includes(method));
    const isPreorderProduct =
      (product as CartItem).isPreorderCheckout === true ||
      product.preorderMode === "preorder_only";
    const oppositeModeItems = items.filter(
      (item) => Boolean(item.isPreorderCheckout) !== isPreorderProduct,
    );
    if (oppositeModeItems.length > 0) {
      toast({
        title: "Keep one order type in your cart",
        description: isPreorderProduct
          ? "Your cart has regular items. Place or remove them before adding preorder products."
          : "Your cart has preorder items. Place or remove them before adding regular products.",
        duration: 4500,
        variant: "destructive",
      });
      return;
    }
    const selectedPreorderDate = isPreorderProduct
      ? (product as CartItem).preorderDeliveryDate ??
        items.find((item) => item.isPreorderCheckout)?.preorderDeliveryDate ??
        null
      : null;
    if (isPreorderProduct) {
      const firstFutureDate = addDaysToDateKey(getIndiaDateKey(), 1);
      const preorderAvailability = [
        ...items
          .filter((item) => item.isPreorderCheckout)
          .flatMap((item) => item.preorderAvailabilityRules ?? [item.preorderAvailability]),
        ...((product as CartItem).preorderAvailabilityRules ?? [product.preorderAvailability]),
      ];
      if (
        !selectedPreorderDate ||
        selectedPreorderDate < firstFutureDate ||
        !isPreorderDateAvailableForAll(selectedPreorderDate, preorderAvailability)
      ) {
        toast({
          title: "Choose an available preorder date",
          description: "Select a valid future delivery date for every preorder item before adding this product.",
          variant: "destructive",
        });
        return;
      }
    }
    const cartProduct = {
      ...product,
      id: getCartLineId(cartBaseId, selectedCuttingMethods, {
        pieces: product.pieces,
        serves: product.serves,
      }),
      cartBaseId,
      availableCuttingMethods,
      cuttingMethods: selectedCuttingMethods,
    } as CartItem;

    const currentItem = items.find((item) => String(item.id) === String(cartProduct.id));
    const requested = Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 0;
    let acceptedQuantity = Math.min(
      requested,
      Math.max(0, calcMaxQty({ ...cartProduct, quantity: currentItem?.quantity ?? 0 }, items, liveStockByProductId, liveProductsLoaded) - (currentItem?.quantity ?? 0)),
    );
    if (acceptedQuantity <= 0) return;
    setItems((current) => {
      // A cart can only contain one checkout mode. Preorder orders use a
      // calendar date, while normal orders use the regular delivery flow.
      // If another tab added the opposite type, preserve the cart unchanged.
      const hasOppositeModeItems = current.some(
        (item) => Boolean(item.isPreorderCheckout) !== isPreorderProduct,
      );
      if (hasOppositeModeItems) return current;
      const existing = current.find((i) => String(i.id) === String(cartProduct.id));
      const candidate = {
        ...cartProduct,
        quantity: existing?.quantity ?? 0,
      } as CartItem;
      const maxTotal = calcMaxQty(
        candidate,
        current,
        liveStockByProductId,
        liveProductsLoaded,
      );
      const currentQty = existing?.quantity ?? 0;
      const requestedQuantity = Number.isFinite(quantity)
        ? Math.max(0, Math.floor(quantity))
        : 0;
      acceptedQuantity = Math.min(
        requestedQuantity,
        Math.max(0, maxTotal - currentQty),
      );
      if (acceptedQuantity <= 0) {
        return current;
      }

      if (existing) {
        return current.map((item) => {
          if (String(item.id) === String(cartProduct.id)) {
            return {
              ...item,
              quantity: item.quantity + acceptedQuantity,
              ...(cartProduct.addOns?.length ? { addOns: cartProduct.addOns } : {}),
              isPreorderCheckout: isPreorderProduct,
              preorderDeliveryDate: selectedPreorderDate ?? item.preorderDeliveryDate ?? null,
            };
          }
          if (item.isPreorderCheckout && selectedPreorderDate) {
            return { ...item, preorderDeliveryDate: selectedPreorderDate };
          }
          return item;
        });
      }
      return [
        ...current.map((item) =>
          item.isPreorderCheckout && selectedPreorderDate
            ? { ...item, preorderDeliveryDate: selectedPreorderDate }
            : item,
        ),
        {
        ...cartProduct,
          quantity: acceptedQuantity,
          isPreorderCheckout:
            isPreorderProduct,
          preorderDeliveryDate: selectedPreorderDate,
        },
      ];
    });

    if (acceptedQuantity <= 0) return;
    if (!isPreviewOnly) trackMeta("AddToCart", {
      content_ids: [String((product as CartItem).originalId ?? product.id)],
      content_type: "product",
      value: Number(product.price ?? 0) * acceptedQuantity,
      currency: "INR",
    });
    toast({
      title: "Fresh catch added to your Tokri!",
      duration: 2000,
    });
    if (openCart) setIsCartOpen(true);
  };

  const removeFromCart = (productId: string | number) => {
    setItems((current) => {
      const removed = current.find((item) => String(item.id) === String(productId));
      const next = current.filter((item) => String(item.id) !== String(productId));
      if (!removed?.offerId || removed.offerIsFree === true) return next;
      const hasPaidOfferItem = next.some((item) =>
        item.offerId === removed.offerId &&
        item.offerIsFree !== true &&
        Number(item.offerEffectivePrice ?? item.basePrice ?? item.price) > 0,
      );
      return hasPaidOfferItem
        ? next
        : next.filter((item) =>
            !(item.offerId === removed.offerId && item.offerIsFree === true),
          );
    });
  };

  const updateQuantity = (productId: string | number, quantity: number) => {
    if (quantity < 1) {
      removeFromCart(productId);
      return;
    }
    setItems((current) => {
      const item = current.find((i) => String(i.id) === String(productId));
      if (!item) return current;

      let nextQuantity = item.offerIsFree === true ? 1 : Math.floor(quantity);
      if (nextQuantity > item.quantity) {
        const maxTotal = calcMaxQty(
          item,
          current,
          liveStockByProductId,
          liveProductsLoaded,
        );
        nextQuantity = Math.min(nextQuantity, maxTotal);
        // Stock may have changed since the item entered the cart. Keep the
        // current quantity so the shopper can reduce it with the minus button.
        if (nextQuantity <= item.quantity) return current;
      }
      return current.map((i) =>
        String(i.id) === String(productId) ? { ...i, quantity: nextQuantity } : i,
      );
    });
  };

  const updateInstruction = (productId: string | number, instruction: string) => {
    setItems((current) =>
      current.map((i) => (String(i.id) === String(productId) ? { ...i, instruction } : i))
    );
  };

  const updateCuttingMethods = (productId: string | number, methods: string[]) => {
    setItems((current) => {
      const item = current.find((candidate) => String(candidate.id) === String(productId));
      if (!item) return current;

      const selected = normalizeCuttingMethods(methods).filter((method) =>
        (item.availableCuttingMethods ?? []).includes(method),
      );
      const cartBaseId = item.cartBaseId ?? String(item.id).split("::cutting::")[0];
      const nextId = getCartLineId(cartBaseId, selected, {
        pieces: item.pieces,
        serves: item.serves,
      });
      if (nextId === String(item.id)) return current;

      const duplicate = current.find(
        (candidate) => String(candidate.id) === nextId && String(candidate.id) !== String(item.id),
      );
      if (duplicate) {
        return current
          .filter((candidate) => String(candidate.id) !== String(item.id))
          .map((candidate) =>
            String(candidate.id) === nextId
              ? { ...candidate, quantity: candidate.quantity + item.quantity }
              : candidate,
          );
      }

      return current.map((candidate) =>
        String(candidate.id) === String(item.id)
          ? { ...candidate, id: nextId, cartBaseId, cuttingMethods: selected }
          : candidate,
      );
    });
  };

  const updateAddOnQuantity = (
    productId: string | number,
    addOn: Omit<CartAddOn, "quantity">,
    quantity: number,
  ) => {
    setItems((current) => current.map((item) => {
      if (String(item.id) !== String(productId)) return item;
      const selections = item.addOns ?? [];
      const existing = selections.find(
        (selection) => selection.addOnProductId === addOn.addOnProductId,
      );
      if (quantity <= 0) {
        return {
          ...item,
          addOns: selections.filter(
            (selection) => selection.addOnProductId !== addOn.addOnProductId,
          ),
        };
      }
      const safeQuantity = Math.min(99, Math.max(1, Math.floor(quantity)));
      const updated = { ...addOn, quantity: safeQuantity };
      return {
        ...item,
        addOns: existing
          ? selections.map((selection) =>
              selection.addOnProductId === addOn.addOnProductId ? updated : selection,
            )
          : [...selections, updated],
      };
    }));
  };

  const updatePreorderDeliveryDate = useCallback((dateKey: string) => {
    setItems((current) => current.map((item) =>
      item.isPreorderCheckout
        ? { ...item, preorderDeliveryDate: dateKey }
        : item,
    ));
  }, []);

  const clearCart = () => {
    setItems([]);
    setNextDayDeliverySelected(false);
  };

  // Exposed to components for disabling +/- buttons and capping qty pickers
  const computeMaxQty = useCallback(
    (item: CartItem): number =>
      calcMaxQty(item, items, liveStockByProductId, liveProductsLoaded),
    [items, liveStockByProductId, liveProductsLoaded],
  );

  const totalItems = pricedItems.reduce(
    (acc, item) =>
      acc +
      item.quantity +
      (item.addOns ?? []).reduce((addOnCount, addOn) => addOnCount + addOn.quantity, 0),
    0,
  );
  const totalPrice = pricedItems.reduce(
    (acc, item) =>
      acc +
      (item.price || 0) * item.quantity +
      (item.addOns ?? []).reduce(
        (addOnTotal, addOn) => addOnTotal + addOn.price * addOn.quantity,
        0,
      ),
    0
  );

  const discountAmount = appliedCoupon
    ? appliedCoupon.type === "flat"
      ? Math.min(appliedCoupon.discountValue, totalPrice)
      : Math.round((totalPrice * appliedCoupon.discountValue) / 100)
    : 0;

  useEffect(() => {
    if (appliedCoupon && appliedCoupon.minOrderAmount > totalPrice) {
      setAppliedCoupon(null);
    }
  }, [totalPrice, appliedCoupon]);

  useEffect(() => {
    if (items.length === 0) {
      setAppliedCoupon(null);
    }
  }, [items.length]);

  // ── Auto-remove expired batch products from cart ──────────────────────────
  useEffect(() => {
    if (!liveProducts || items.length === 0) return;

    // Build a map of productId → batchExpired flag
    const expiredIds = new Set(
      liveProducts
        .filter((p) => p.batchExpired)
        .map((p) => p.id)
    );

    // Find cart items that are now expired and haven't been notified yet
    const toRemove = items.filter(
      (item) => !item.isCombo && expiredIds.has(getCartProductId(item))
    );
    const newlyExpired = toRemove.filter(
      (item) => !notifiedExpiredIds.current.has(String(item.id))
    );

    if (newlyExpired.length === 0) return;

    // Mark as notified
    newlyExpired.forEach((item) => notifiedExpiredIds.current.add(String(item.id)));

    // Remove from cart
    setItems((current) =>
      current.filter((item) => item.isCombo || !expiredIds.has(getCartProductId(item)))
    );

    // Toast listing removed product names
    const names = newlyExpired.map((i) => i.name).join(", ");
    toast({
      title: "Items removed from your cart",
      description: `${names} ${newlyExpired.length === 1 ? "is" : "are"} now out of stock and ${newlyExpired.length === 1 ? "has" : "have"} been removed.`,
      variant: "destructive",
      duration: 6000,
    });
  }, [liveProducts, items, toast]);

  // When an item is later re-added to cart, clear its notified state so future
  // expiry events are surfaced again
  useEffect(() => {
    items.forEach((item) => {
      notifiedExpiredIds.current.delete(getCartProductId(item));
    });
  }, [items]);

  return (
    <CartContext.Provider
      value={{
        items: pricedItems,
        addToCart,
        removeFromCart,
        updateQuantity,
        updateInstruction,
        updateCuttingMethods,
        updateAddOnQuantity,
        updatePreorderDeliveryDate,
        nextDayDeliverySelected,
        setNextDayDeliverySelected,
        clearCart,
        totalItems,
        totalPrice,
        isCartOpen,
        setIsCartOpen,
        appliedCoupon,
        setAppliedCoupon,
        discountAmount,
        computeMaxQty,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used within a CartProvider");
  return context;
}
