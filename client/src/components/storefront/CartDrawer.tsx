import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useLocation } from "wouter";
import { getAttribution, trackMeta, trackPurchase } from "@/lib/metaTracking";

import Lottie from "lottie-react";
import {
  CheckCircle2, Minus, Plus, ShoppingBag, Trash2,
  MapPin, Banknote, CreditCard, ChevronRight, ClipboardList,
  X, Home, Briefcase, Tag, Navigation, Loader2, AlertCircle, Search, Pencil,
  Ticket, ChevronDown, ChevronUp, CalendarDays
} from "lucide-react";
import popperAnim from "@/assets/lottie/popper.json";
import emptyAddressAnim from "@/assets/lottie/empty-address.json";
import orderSuccessAnim from "@/assets/lottie/order-success.json";
import confettiAnim from "@/assets/lottie/confetti.json";
import emptyCartBagAnim from "@/assets/lottie/empty-cart-bag.json";
import { FreshStockXchangeLogo } from "@/components/storefront/FreshStockXchangeLogo";
import { CustomerAddressFields } from "@/components/storefront/CustomerAddressFields";
import { SearchableCityAreaSelect } from "@/components/storefront/SearchableCityAreaSelect";
import { CuttingMethodSelector } from "@/components/storefront/CuttingMethodSelector";
import { OrderVoiceNoteRecorder } from "@/components/storefront/OrderVoiceNoteRecorder";
import { TEMPORARY_GUEST_CHECKOUT_ENABLED } from "@shared/temporaryGuestCheckout";
import { isValidCuttingMethodSelection } from "@shared/cuttingMethods";
import { formatProductMetadataValue, formatStorePrice } from "@/lib/productVariants";
import { resolveProductImageUrl } from "@/lib/productImageUrl";
import iconWalletImg from "@assets/wallet_1776953301704.png";
import headerCartImg from "@assets/shopping-bag_1774706595493.png";
import iconBinImg from "@assets/bin_1776927610776.png";
import iconHomeTypeImg from "@assets/home_1776927604826.png";
import iconBriefcaseImg from "@assets/briefcase_1776927648499.png";
import iconShippingHomeImg from "@assets/home_1776927604826.png";
import notesIconImg from "@/assets/notes.png";
import giftCardIconImg from "@/assets/gift-card.png";
import tagIconImg from "@/assets/tag.png";
import { useCart, type CartAddOn, type CartItem } from "@/context/CartContext";
import type { AddOnProduct, AddOnProductsResponse } from "@/hooks/use-add-on-products";
import { useCreateOrder } from "@/hooks/use-orders";
import { useProducts } from "@/hooks/use-products";
import { useCustomer } from "@/context/CustomerContext";
import { useHub } from "@/context/HubContext";
import { useCityArea } from "@/context/CityAreaContext";
import { useCoupons } from "@/hooks/use-coupons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getHubHeaders } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ORDER_NOTE_MAX_LENGTH, type CustomerAddress, type Coupon } from "@shared/schema";
import { getValidAddressCoordinates } from "@shared/addressCoordinates";
import { findCityAreaOption } from "@shared/cityAreaPricing";
import {
  normalizeCustomerAddressDraft,
  validateCustomerAddressDraft,
} from "@/lib/customerAddressForm";
import { useGoogleMaps } from "@/hooks/use-google-maps";
import {
  createPlacesSessionToken,
  fetchPlaceSuggestions,
  fetchSelectedPlace,
  getGoogleAddressParts,
  getPlaceSuggestionText,
  reverseGeocodeCoordinates,
} from "@/lib/googleMapsLocation";
import type { GooglePlaceSuggestion } from "@/lib/googleMapsLocation";
import {
  findFirstPreorderDateKey,
  isPreorderDateAvailableForAll,
  normalizePreorderAvailability,
} from "@shared/preorderAvailability";
import {
  addDaysToDateKey,
  applyAutomaticNextDayDelivery,
  formatIndiaDateLabel,
  getIndiaDateKey,
  getIndiaMinutesSinceMidnight,
  NEXT_DAY_DELIVERY_CUTOFF_MINUTES,
} from "@shared/nextDayDelivery";
import { format } from "date-fns";

import noImageImg from "@/assets/coming-soon.png";

const addressTypeColors: Record<string, string> = {
  house: "bg-blue-100 text-blue-700",
  office: "bg-purple-100 text-purple-700",
  other: "bg-amber-100 text-amber-700",
};

const TYPE_OPTIONS = [
  { value: "house" as const, iconImg: iconHomeTypeImg, icon: null, label: "House" },
  { value: "office" as const, iconImg: iconBriefcaseImg, icon: null, label: "Office" },
  { value: "other" as const, iconImg: null, icon: null, label: "Other" },
];

const emptyForm: Omit<CustomerAddress, "id"> = {
  name: "", phone: "", building: "", street: "", area: "",
  cityArea: "", city: "",
  pincode: "", type: "house" as "house" | "office" | "other",
  label: "", instructions: "",
};

function startOfTomorrow(): Date {
  return dateFromKey(addDaysToDateKey(getIndiaDateKey(), 1));
}

const PREORDER_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateFromKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

function formatPreorderAvailability(item: any): string {
  if (item.isCombo && item.preorderAvailabilityRules?.length) {
    return "Dates depend on included products";
  }
  const rules = item.preorderAvailabilityRules ?? [item.preorderAvailability];
  const earliestDate = findFirstPreorderDateKey(
    addDaysToDateKey(getIndiaDateKey(), 1),
    rules,
  );
  if (!earliestDate) return "No eligible future delivery dates";
  const rule = normalizePreorderAvailability(rules[0]);
  if (rule.type === "all") return "Available on all future dates";
  if (rule.type === "weekdays") {
    const days = (rule.weekdays ?? [0, 1, 2, 3, 4, 5, 6])
      .map((day) => PREORDER_DAY_NAMES[day])
      .join(", ");
    return `Available on ${days}`;
  }
  const days = (rule.weekdays ?? [0, 1, 2, 3, 4, 5, 6])
    .filter((day) => day >= 0 && day <= 6)
    .map((day) => PREORDER_DAY_NAMES[day])
    .join(", ");
  const weekdaySuffix = days && days !== "Sun, Mon, Tue, Wed, Thu, Fri, Sat"
    ? ` on ${days}`
    : "";
  if (rule.startDate && rule.endDate && rule.startDate === rule.endDate) {
    return `Available on ${format(dateFromKey(rule.startDate), "dd MMM yyyy")}${weekdaySuffix}`;
  }
  if (rule.startDate && rule.endDate) {
    return `Available from ${format(dateFromKey(rule.startDate), "dd MMM yyyy")} to ${format(dateFromKey(rule.endDate), "dd MMM yyyy")}${weekdaySuffix}`;
  }
  if (rule.startDate) return `Available from ${format(dateFromKey(rule.startDate), "dd MMM yyyy")}${weekdaySuffix}`;
  if (rule.endDate) return `Available until ${format(dateFromKey(rule.endDate), "dd MMM yyyy")}${weekdaySuffix}`;
  return "Available on all future dates";
}

type StockCheckItem = {
  productId: string;
  quantity: number;
  name: string;
  weightKgPerUnit?: number;
  weightMinKgPerUnit?: number;
  weightMaxKgPerUnit?: number;
  fishBatchId?: string;
  fishWeightKg?: number;
  price?: number | null;
  basePrice?: number | null;
};
type StockCheckResult = {
  inStock: boolean;
  unavailableItems: Array<{ productId: string; name: string; requested: number; available: number }>;
};
type CartStockIssueRow = {
  cartItemId: string | number;
  name: string;
  quantity: number;
  warning: string;
  details: string;
};

async function checkCheckoutStock(
  items: StockCheckItem[],
  hubDbName?: string | null,
): Promise<StockCheckResult> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...getHubHeaders(),
  };
  if (hubDbName) headers["X-Hub-DB"] = hubDbName;

  const response = await fetch("/api/checkout/stock-check", {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ items }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "Could not verify item availability. Please try again.");
  }
  return data as StockCheckResult;
}

function getStockCheckItems(items: CartItem[]): StockCheckItem[] {
  return items.filter((item) => !item.isPreviewOnly && !item.isPreorderCheckout).map((item) => ({
    productId: item.originalId ?? String(item.id),
    quantity: item.quantity,
    name: item.name,
    weightKgPerUnit: item.weightKgPerUnit,
    weightMinKgPerUnit: item.weightMinKgPerUnit,
    weightMaxKgPerUnit: item.weightMaxKgPerUnit,
    fishBatchId: item.fishBatchId,
    fishWeightKg: item.fishWeightKg,
    price: item.offerCatalogPrice ?? item.price,
    basePrice: item.offerCatalogPrice ?? item.basePrice ?? item.price,
  }));
}

function isAddOnEligibleCartItem(item: CartItem): boolean {
  return !item.isPreviewOnly &&
    !item.isCombo &&
    !item.isPreorderCheckout &&
    /fish|prawn|seafood/i.test(String(item.category ?? ""));
}

function isAddOnCompatible(product: AddOnProduct, item: CartItem): boolean {
  const category = String(item.category ?? "").trim().toLocaleLowerCase("en-IN");
  return product.standalonePurchaseAllowed === false &&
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

function toCartAddOn(product: AddOnProduct): Omit<CartAddOn, "quantity"> {
  return {
    addOnProductId: String(product.id),
    name: product.name,
    price: Number(product.price),
    weight: product.weight ?? null,
    description: product.description ?? null,
    imageUrl: product.imageUrl ?? null,
  };
}

function getCartStockIssueRows(
  items: CartItem[],
  result: StockCheckResult,
): CartStockIssueRow[] {
  const rows: CartStockIssueRow[] = [];

  for (const item of items) {
    const itemProductId = item.originalId ?? String(item.id);
    const relatedIssues = result.unavailableItems.filter((issue) =>
      issue.productId === itemProductId ||
      (item.isCombo && item.comboIncludes?.some(
        (include) => String(include.productId) === issue.productId,
      )),
    );

    if (relatedIssues.length === 0) continue;
    const completelyOutOfStock = relatedIssues.some((issue) => issue.available <= 0);
    const warning = completelyOutOfStock
      ? "Item went out of stock"
      : item.isCombo
        ? "Not enough stock for this combo"
        : `Only ${relatedIssues[0].available} available; reduce the quantity`;
    rows.push({
      cartItemId: item.id,
      name: item.name,
      quantity: item.quantity,
      warning,
      details: relatedIssues
        .map((issue) => {
          const unit = item.weightKgPerUnit ? " kg" : "";
          return `${issue.name}: ${issue.available}${unit} available, ${issue.requested}${unit} requested`;
        })
        .join("; "),
    });
  }

  return rows;
}

function getCartStockWarnings(
  items: CartItem[],
  result: StockCheckResult,
): Record<string, string> {
  return Object.fromEntries(
    getCartStockIssueRows(items, result)
      .map((row) => [row.cartItemId, row.warning]),
  );
}

function areStockWarningsEqual(
  current: Record<string, string>,
  next: Record<string, string>,
): boolean {
  const currentKeys = Object.keys(current);
  const nextKeys = Object.keys(next);
  return currentKeys.length === nextKeys.length &&
    currentKeys.every((key) => current[key] === next[key]);
}

export function CartDrawer() {
  const { isCartOpen, setIsCartOpen, items, updateQuantity, updateInstruction, updateCuttingMethods, updateAddOnQuantity, updatePreorderDeliveryDate, nextDayDeliverySelected, setNextDayDeliverySelected, removeFromCart, totalPrice, clearCart, appliedCoupon, setAppliedCoupon, discountAmount, computeMaxQty } = useCart();
  const { mutate: createOrder, isPending } = useCreateOrder();
  const { customer, isLoading: isCustomerLoading } = useCustomer();
  const isGuestCheckout = TEMPORARY_GUEST_CHECKOUT_ENABLED && !customer;
  const { selectedSubHub, isHubReady } = useHub();
  const {
    cityAreas,
    selectedCityArea,
    setSelectedCityArea,
    isCityAreasLoading,
    cityAreasError,
    reloadCityAreas,
  } = useCityArea();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const { data: liveProducts = [] } = useProducts();
  const addOnMainProductIds = useMemo(
    () => [...new Set(
      items
        .filter(isAddOnEligibleCartItem)
        .map((item) => item.originalId ?? String(item.id))
        .filter((id) => /^[a-f\d]{24}$/i.test(id)),
    )].sort(),
    [items],
  );
  const addOnProductsQuery = useQuery<AddOnProductsResponse>({
    queryKey: ["/api/checkout/add-on-products", selectedSubHub?.id, addOnMainProductIds],
    enabled: Boolean(isHubReady && selectedSubHub?.id && addOnMainProductIds.length > 0),
    staleTime: 30_000,
    queryFn: async () => {
      const params = new URLSearchParams({
        subHubId: String(selectedSubHub?.id),
        mainProductIds: addOnMainProductIds.join(","),
      });
      const response = await fetch(`/api/checkout/add-on-products?${params.toString()}`, {
        credentials: "include",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.message || "Add-ons could not be loaded.");
      }
      return result as AddOnProductsResponse;
    },
  });
  const addOnProducts = addOnProductsQuery.data?.addOnProducts ?? [];

  useEffect(() => {
    if (!addOnProductsQuery.data) return;
    const productById = new Map(
      addOnProducts.map((product) => [String(product.id), product]),
    );
    for (const item of items) {
      for (const selected of item.addOns ?? []) {
        const product = productById.get(selected.addOnProductId);
        if (!product) continue;
        const latest = toCartAddOn(product);
        if (
          selected.name !== latest.name ||
          selected.price !== latest.price ||
          selected.weight !== latest.weight ||
          selected.description !== latest.description ||
          selected.imageUrl !== latest.imageUrl
        ) {
          updateAddOnQuantity(item.id, latest, selected.quantity);
        }
      }
    }
  }, [addOnProductsQuery.data, addOnProducts, items, updateAddOnQuantity]);

  const [isSuccess, setIsSuccess] = useState(false);
  const [orderNote, setOrderNote] = useState("");
  const [orderVoiceNoteId, setOrderVoiceNoteId] = useState<string | null>(null);
  const [isVoiceNoteBusy, setIsVoiceNoteBusy] = useState(false);
  const [successDeliveryDate, setSuccessDeliveryDate] = useState<string | null>(null);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [isRazorpayOpen, setIsRazorpayOpen] = useState(false);
  const razorpayOpenRef = useRef(false);
  const updateRazorpayOpen = (open: boolean) => {
    razorpayOpenRef.current = open;
    setIsRazorpayOpen(open);
  };
  const [cartStockWarnings, setCartStockWarnings] = useState<Record<string, string>>({});
  const [isStockIssueDialogOpen, setIsStockIssueDialogOpen] = useState(false);
  const [stockIssueRows, setStockIssueRows] = useState<CartStockIssueRow[]>([]);
  const paymentSucceededRef = useRef(false);
  // Guards against a duplicate order: Razorpay's own `handler` callback and the
  // `visibilitychange` UPI-resume poll can BOTH detect the same successful payment
  // (e.g. the tab regains focus and fires visibilitychange slightly before/after
  // Razorpay's checkout.js internally confirms the payment and calls `handler`).
  // Whichever path gets here first synchronously flips this to true; the other
  // path checks it (with no `await` in between the check and the set, so it's
  // atomic in JS's single-threaded event loop) and bails out instead of also
  // calling createOrder for the same payment.
  const orderClaimedRef = useRef(false);
  // Mobile UPI return refs — store pending Razorpay order so we can poll when user comes back from GPay
  const pendingRzpOrderIdRef = useRef<string | null>(null);
  const pendingRzpCancelTokenRef = useRef<string | null>(null);
  const pendingSelectedAddressRef = useRef<any>(null);
  const pendingDeliveryDateRef = useRef<string | null>(null);
  const razorpayInstanceRef = useRef<any>(null);
  const cartStockCheckInFlightRef = useRef(false);
  const returningFromUpiRef = useRef(false);
  const openStockIssueDialog = (result: StockCheckResult) => {
    const rows = getCartStockIssueRows(items, result);
    setCartStockWarnings(
      Object.fromEntries(rows.map((row) => [row.cartItemId, row.warning])),
    );
    setStockIssueRows(rows);
    setIsStockIssueDialogOpen(true);
  };
  const removeStockIssueItems = () => {
    const itemIds = new Set(stockIssueRows.map((row) => row.cartItemId));
    itemIds.forEach((id) => removeFromCart(id));
    setCartStockWarnings((current) => {
      const next = { ...current };
      itemIds.forEach((id) => delete next[id]);
      return next;
    });
    setStockIssueRows([]);
    setIsStockIssueDialogOpen(false);
  };
  const findStockIssueReplacements = () => {
    removeStockIssueItems();
    setIsCartOpen(false);
  };
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "online">("online");
  const onlineGateway = "phonepe" as const;
  const [phonePeEnabled, setPhonePeEnabled] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [guestAddress, setGuestAddress] = useState<CustomerAddress | null>(null);
  const [expandedInstructions, setExpandedInstructions] = useState<Record<number, boolean>>({});
  const [useWallet, setUseWallet] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/phonepe/config")
      .then((response) => response.ok ? response.json() : { enabled: false })
      .then((data) => {
        if (active) {
          const enabled = data.enabled === true;
          setPhonePeEnabled(enabled);
        }
      })
      .catch(() => {
        if (active) setPhonePeEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const showRazorpaySuccess = useCallback((order?: { id?: string | null; orderId?: string | null; total?: number | null; deliveryDate?: string | null }) => {
    if (order) trackPurchase(order);
    orderClaimedRef.current = true;
    paymentSucceededRef.current = true;
    razorpayOpenRef.current = false;
    setIsRazorpayOpen(false);
    razorpayInstanceRef.current?.close?.();
    razorpayInstanceRef.current = null;
    pendingRzpOrderIdRef.current = null;
    pendingRzpCancelTokenRef.current = null;
    pendingSelectedAddressRef.current = null;
    returningFromUpiRef.current = false;
    setIsCartOpen(true);
    setSuccessDeliveryDate(order?.deliveryDate ?? pendingDeliveryDateRef.current);
    pendingDeliveryDateRef.current = null;
    setIsSuccess(true);
    clearCart();
    setUseWallet(false);
    setIsProcessingPayment(false);
    window.setTimeout(() => {
      paymentSucceededRef.current = false;
    }, 1500);
  }, [clearCart, setIsCartOpen, setUseWallet]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const phonepeOrderId = params.get("phonepeOrderId");
    if (!phonepeOrderId) return;

    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    setIsProcessingPayment(true);

    const cleanReturnUrl = () => {
      const current = new URL(window.location.href);
      current.searchParams.delete("phonepeOrderId");
      window.history.replaceState(
        {},
        "",
        `${current.pathname}${current.search}${current.hash}`,
      );
    };

    const checkPayment = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const response = await fetch(
          `/api/phonepe/order-status/${encodeURIComponent(phonepeOrderId)}`,
          { credentials: "include" },
        );
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.message || "Could not verify PhonePe payment.");
        if (result.paid === true) {
          cleanReturnUrl();
          queryClient.invalidateQueries({ queryKey: ["/api/orders"] });
          queryClient.invalidateQueries({ queryKey: ["/api/customer/me"] });
          showRazorpaySuccess({ orderId: result.orderId, total: result.total, deliveryDate: result.deliveryDate });
          return;
        }
        if (String(result.state).toUpperCase() === "MANUAL_REVIEW") {
          cleanReturnUrl();
          setIsProcessingPayment(false);
          setIsCartOpen(true);
          toast({
            title: "Payment needs confirmation",
            description: "Do not try to pay again. Contact support to confirm this payment and order.",
            variant: "destructive",
          });
          return;
        }
        if (["FAILED", "EXPIRED", "CANCELLED", "DECLINED"].includes(String(result.state).toUpperCase())) {
          cleanReturnUrl();
          setIsProcessingPayment(false);
          setIsCartOpen(true);
          toast({
            title: "PhonePe payment was not completed",
            description: "Your cart is still available. You can try again.",
            variant: "destructive",
          });
          return;
        }
        if (attempts >= 60) {
          setIsProcessingPayment(false);
          setIsCartOpen(true);
          toast({
            title: "Payment is still being confirmed",
            description: "Please don’t pay again. Refresh this page to check the order status.",
          });
          return;
        }
        timer = window.setTimeout(checkPayment, 2_000);
      } catch (error: any) {
        if (attempts >= 60) {
          setIsProcessingPayment(false);
          setIsCartOpen(true);
          toast({
            title: "Could not confirm the payment yet",
            description: error?.message || "Please refresh this page before trying to pay again.",
            variant: "destructive",
          });
          return;
        }
        timer = window.setTimeout(checkPayment, 2_000);
      }
    };

    void checkPayment();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [queryClient, setIsCartOpen, showRazorpaySuccess, toast]);
  const requestPendingRazorpayOrderCleanup = useCallback(async (
    orderId: string | null | undefined,
    cancelToken: string | null | undefined,
    options?: { reason?: "failed" | "abandoned"; paymentId?: string | null },
  ): Promise<"completed" | "processing" | "failed" | "cancelled" | "unknown"> => {
    if (!orderId || !cancelToken) return "unknown";
    try {
      const response = await fetch("/api/razorpay/cancel-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ razorpayOrderId: orderId, cancelToken, ...options }),
        keepalive: true,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) return "unknown";
      if (result.result === "completed") {
        showRazorpaySuccess(result.order);
        return "completed";
      }
      if (result.result === "processing") return "processing";
      if (result.result === "failed") return "failed";
      if (result.result === "cancelled") return "cancelled";
      return "unknown";
    } catch {
      return "unknown";
    }
  }, [showRazorpaySuccess]);
  const handlePendingRazorpayFailure = useCallback((message: string) => {
    const instance = razorpayInstanceRef.current;
    orderClaimedRef.current = true;
    paymentSucceededRef.current = true;
    pendingRzpOrderIdRef.current = null;
    pendingRzpCancelTokenRef.current = null;
    pendingSelectedAddressRef.current = null;
    razorpayInstanceRef.current = null;
    updateRazorpayOpen(false);
    instance?.close?.();
    setIsProcessingPayment(false);
    setIsCartOpen(true);
    window.setTimeout(() => {
      paymentSucceededRef.current = false;
    }, 1500);
    toast({ title: message, variant: "destructive" });
  }, [setIsCartOpen, toast]);

  // Coupon state
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState("");
  const [showAllCoupons, setShowAllCoupons] = useState(false);
  const [couponExpanded, setCouponExpanded] = useState(true);
  const [selectedDeliveryDate, setSelectedDeliveryDate] = useState<Date>(() => {
    const savedDate = items.find((item) => item.isPreorderCheckout)?.preorderDeliveryDate;
    return savedDate ? dateFromKey(savedDate) : dateFromKey(addDaysToDateKey(getIndiaDateKey(), 1));
  });
  const [scheduleNow, setScheduleNow] = useState<Date>(() => new Date());
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [applyingCouponId, setApplyingCouponId] = useState<string | null>(null);

  const { data: allCoupons = [] } = useCoupons();

  // Per-user coupon usage from the server (only fetched when logged in and cart is open)
  const { data: userCouponUsage = {} } = useQuery<Record<string, { usedCount: number; limit: number; isExhausted: boolean; message: string }>>({
    queryKey: ["/api/coupons/user-usage"],
    enabled: isCartOpen && !!customer,
    staleTime: 0,
  });

  // Collect unique coupon IDs across all cart items
  const allCartCouponIds = [...new Set(items.flatMap(item => (item as any).couponIds ?? []))];
  const cartCoupons = allCoupons.filter(c => allCartCouponIds.includes(c.id));

  const isCouponExhausted = (c: Coupon) => !!customer && !!(userCouponUsage[c.code]?.isExhausted);
  const isCouponApplicable = (c: Coupon) => c.isActive && c.minOrderAmount <= totalPrice && !isCouponExhausted(c);

  // A coupon is visible to this customer if:
  // - applicableCustomers is empty (open to all), OR
  // - the logged-in customer's id is in the list
  const isCouponVisibleToCustomer = (c: Coupon) => {
    if (!c.applicableCustomers || c.applicableCustomers.length === 0) return true;
    if (!customer) return false;
    return c.applicableCustomers.includes(customer.id);
  };

  // Hide exhausted coupons, coupons not targeted at this customer, and coupons hidden from website
  const visibleCartCoupons = cartCoupons.filter(
    (coupon) =>
      coupon.visibleOnWebsite !== false &&
      !isCouponExhausted(coupon) &&
      isCouponVisibleToCustomer(coupon) &&
      (customer || (!coupon.isFirstTimeOnly && coupon.code !== "WELCOME100")),
  );

  const validateCouponViaApi = async (code: string): Promise<{ valid: boolean; message: string }> => {
    const res = await fetch("/api/coupon/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getHubHeaders() },
      body: JSON.stringify({ couponCode: code, cartTotal: totalPrice, userId: customer?.phone ?? null }),
    });
    return res.json();
  };

  const applyCartCoupon = async (coupon: Coupon) => {
    // Check exhaustion first (client-side, from pre-fetched user usage)
    if (isCouponExhausted(coupon)) {
      setCouponError(userCouponUsage[coupon.code]?.message || "Coupon limit reached");
      return;
    }
    if (coupon.minOrderAmount > totalPrice) {
      const needed = coupon.minOrderAmount - totalPrice;
      setCouponError(`Add ₹${needed} more to your cart to use this coupon`);
      return;
    }
    setIsApplyingCoupon(true);
    setApplyingCouponId(coupon.id);
    setCouponError("");
    try {
      const result = await validateCouponViaApi(coupon.code);
      if (result.valid) {
        setAppliedCoupon(coupon);
        setCouponInput("");
      } else {
        const msg = result.message || "";
        const isUsageMsg = msg.toLowerCase().includes("usage limit") || msg.toLowerCase().includes("reached its");
        setCouponError(isUsageMsg ? "Invalid coupon code" : msg || "Coupon could not be applied");
      }
    } catch {
      setCouponError("Failed to validate coupon. Please try again.");
    } finally {
      setIsApplyingCoupon(false);
      setApplyingCouponId(null);
    }
  };

  const applyFromInput = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    const coupon = cartCoupons.find(c => c.code === code);
    if (!coupon) {
      setCouponError("This code is not valid for items in your cart");
      return;
    }
    await applyCartCoupon(coupon);
  };

  // Clear coupon error when cart is opened (stale errors from previous sessions shouldn't persist)
  useEffect(() => {
    if (isCartOpen) {
      setCouponError("");
    }
  }, [isCartOpen]);

  // Clear coupon error when usage data refreshes and the applied/errored coupon is now valid
  useEffect(() => {
    if (!couponError || !userCouponUsage) return;
    // Find the coupon that caused the error (by checking if any cart coupon now shows not-exhausted)
    const allNowValid = cartCoupons.every(c => !userCouponUsage[c.code]?.isExhausted);
    if (allNowValid) setCouponError("");
  }, [userCouponUsage]);

  // Clear coupon input when cart is emptied
  useEffect(() => {
    if (items.length === 0) {
      setCouponError("");
      setCouponInput("");
    }
  }, [items.length]);

  const isPreorderCart = items.some((item) => item.isPreorderCheckout);
  const isAfterDeliveryCutoff =
    getIndiaMinutesSinceMidnight(scheduleNow) >= NEXT_DAY_DELIVERY_CUTOFF_MINUTES;
  const todayDeliveryDate = getIndiaDateKey(scheduleNow);
  const tomorrowDeliveryDate = addDaysToDateKey(todayDeliveryDate, 1);
  const currentDeliverySchedule = applyAutomaticNextDayDelivery(
    {
      deliveryType: "delivery",
      orderType: isPreorderCart ? "preorder" : "normal",
      scheduleType: "standard",
      deliveryDate: nextDayDeliverySelected ? tomorrowDeliveryDate : todayDeliveryDate,
      nextDayOrder: nextDayDeliverySelected,
    },
    scheduleNow,
  );
  const isNextDayDelivery = !isPreorderCart && currentDeliverySchedule.nextDayOrder;

  useEffect(() => {
    const refreshScheduleClock = () => setScheduleNow(new Date());
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshScheduleClock();
    };
    const interval = window.setInterval(refreshScheduleClock, 15_000);
    window.addEventListener("focus", refreshScheduleClock);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshScheduleClock);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const preorderItems = useMemo(
    () => items
      .filter((item) => item.isPreorderCheckout)
      .map((item) => {
        const liveProduct = liveProducts.find((product) => String(product.id) === String(item.id));
        // Keep quantity/instructions from the cart while using the newest
        // product availability schedule from the polling query.
        return liveProduct ? { ...item, ...liveProduct } : item;
      }),
    [items, liveProducts],
  );

  const getDateKey = useCallback((date: Date): string => (
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
  ), []);

  const isPreorderProductDateAvailable = useCallback((date: Date): boolean => {
    const dateKey = getDateKey(date);
    return isPreorderDateAvailableForAll(
      dateKey,
      preorderItems.flatMap((item) =>
        item.preorderAvailabilityRules ?? [item.preorderAvailability],
      ),
    );
  }, [getDateKey, preorderItems]);

  const isPreorderDateSelectable = useCallback((date: Date): boolean => {
    // Preorders are for future delivery only. Keep today and all earlier dates
    // unavailable even if a slot or product schedule happens to match.
    if (getDateKey(date) < addDaysToDateKey(getIndiaDateKey(), 1)) return false;
    return isPreorderProductDateAvailable(date);
  }, [isPreorderProductDateAvailable]);

  const firstValidPreorderDate = useMemo(() => {
    if (!isPreorderCart || preorderItems.length === 0) return startOfTomorrow();
    const candidate = startOfTomorrow();
    // Availability ranges are finite or weekday based. Search two years, which
    // avoids rendering a large set of calendar buttons while still finding the
    // next valid configured date.
    for (let index = 0; index < 730; index += 1) {
      if (isPreorderDateSelectable(candidate)) return new Date(candidate);
      candidate.setDate(candidate.getDate() + 1);
    }
    return null;
  }, [isPreorderCart, isPreorderDateSelectable, preorderItems.length]);

  useEffect(() => {
    if (!isPreorderCart) return;
    const savedDate = preorderItems.find((item) => item.preorderDeliveryDate)?.preorderDeliveryDate;
    if (savedDate) {
      if (getDateKey(selectedDeliveryDate) !== savedDate) {
        setSelectedDeliveryDate(dateFromKey(savedDate));
      }
      return;
    }
    if (!firstValidPreorderDate) return;
    if (!isPreorderDateSelectable(selectedDeliveryDate)) {
      setSelectedDeliveryDate(firstValidPreorderDate);
      updatePreorderDeliveryDate(getDateKey(firstValidPreorderDate));
    }
  }, [
    isPreorderCart,
    preorderItems,
    selectedDeliveryDate,
    firstValidPreorderDate,
    isPreorderDateSelectable,
    updatePreorderDeliveryDate,
    getDateKey,
  ]);

  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState(emptyForm);
  const [editingAddress, setEditingAddress] = useState<CustomerAddress | null>(null);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [geoFilling, setGeoFilling] = useState(false);
  const [geoFillStatus, setGeoFillStatus] = useState<"idle" | "success" | "error">("idle");
  const [geoFillMessage, setGeoFillMessage] = useState("");
  const { ready: mapsReady, error: mapsLoadError, errorMessage: mapsErrorMessage } = useGoogleMaps(showAddForm);

  const [locSearch, setLocSearch] = useState("");
  const [locResults, setLocResults] = useState<GooglePlaceSuggestion[]>([]);
  const [locSearching, setLocSearching] = useState(false);
  const [locSearchFailed, setLocSearchFailed] = useState(false);
  const [showLocDropdown, setShowLocDropdown] = useState(false);
  useEffect(() => {
    if (!isCustomerLoading && isGuestCheckout && !guestAddress) {
      setShowAddForm(true);
    }
  }, [isCustomerLoading, isGuestCheckout, guestAddress]);
  const locTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const locInputRef = useRef<HTMLInputElement>(null);
  const locPlacesSessionTokenRef = useRef<any>(null);
  const locSearchRequestIdRef = useRef(0);

  useEffect(() => {
    if (locTimeoutRef.current) clearTimeout(locTimeoutRef.current);
    const q = locSearch.trim();
    if (q.length < 2) {
      setLocResults([]);
      setLocSearching(false);
      setLocSearchFailed(false);
      setShowLocDropdown(q.length > 0);
      if (!q) locPlacesSessionTokenRef.current = null;
      return;
    }
    if (!mapsReady) {
      setLocResults([]);
      setLocSearching(!mapsLoadError);
      setShowLocDropdown(true);
      return;
    }
    const requestId = ++locSearchRequestIdRef.current;
    setLocSearching(true);
    setLocSearchFailed(false);
    setShowLocDropdown(true);
    locTimeoutRef.current = setTimeout(async () => {
      try {
        if (!locPlacesSessionTokenRef.current) {
          locPlacesSessionTokenRef.current = createPlacesSessionToken();
        }
        const results = await fetchPlaceSuggestions(q, locPlacesSessionTokenRef.current);
        if (requestId !== locSearchRequestIdRef.current) return;
        setLocResults(results);
      } catch {
        if (requestId !== locSearchRequestIdRef.current) return;
        setLocResults([]);
        setLocSearchFailed(true);
      } finally {
        if (requestId === locSearchRequestIdRef.current) setLocSearching(false);
      }
    }, 350);
    return () => {
      if (locTimeoutRef.current) clearTimeout(locTimeoutRef.current);
      if (locSearchRequestIdRef.current === requestId) locSearchRequestIdRef.current += 1;
    };
  }, [locSearch, mapsLoadError, mapsReady]);

  const handleLocResultSelect = useCallback(async (suggestion: GooglePlaceSuggestion) => {
    locSearchRequestIdRef.current += 1;
    setLocSearching(true);
    try {
      const place = await fetchSelectedPlace(suggestion.placePrediction);
      const parts = getGoogleAddressParts(place.addressComponents ?? []);
      const displayName = typeof place.displayName === "string"
        ? place.displayName
        : place.displayName?.text ?? "";
      const placeName = displayName && displayName !== parts.area ? displayName : "";
      setAddForm((form) => ({
        ...form,
        building: placeName || form.building,
        street: parts.street || form.street,
        area: parts.area || parts.city || form.area,
        pincode: parts.pincode || form.pincode,
      }));
      setGeoFillStatus("success");
      const summary = [placeName, parts.street, parts.area || parts.city, parts.pincode].filter(Boolean).join(", ");
      setGeoFillMessage(`Auto-filled: ${summary || place.formattedAddress || "please verify the fields below"}`);
    } catch {
      setGeoFillStatus("error");
      setGeoFillMessage("Place details could not be loaded. Please fill the address manually.");
    } finally {
      setLocSearching(false);
    }
    setLocSearch("");
    setLocResults([]);
    setShowLocDropdown(false);
    locPlacesSessionTokenRef.current = null;
    setLocSearchFailed(false);
  }, []);

  const savedAddresses: CustomerAddress[] = customer?.addresses ?? (
    isGuestCheckout && guestAddress ? [guestAddress] : []
  );

  const activeAddressId = selectedAddressId ?? (savedAddresses[0]?.id || null);
  const activeSavedAddress = savedAddresses.find((address) => address.id === activeAddressId);

  useEffect(() => {
    if (isCityAreasLoading || !activeAddressId) return;
    const activeAddress = savedAddresses.find((address) => address.id === activeAddressId);
    if (!activeAddress) return;
    const matchingArea = findCityAreaOption(
      cityAreas,
      activeAddress.cityArea || activeAddress.area || activeAddress.city,
    );
    setSelectedCityArea(matchingArea?.name ?? null);
  }, [
    activeAddressId,
    cityAreas,
    isCityAreasLoading,
    savedAddresses,
    setSelectedCityArea,
  ]);

  const handleSavedAddressSelect = (address: CustomerAddress) => {
    setSelectedAddressId(address.id);
    const matchingArea = findCityAreaOption(
      cityAreas,
      address.cityArea || address.area || address.city,
    );
    setSelectedCityArea(matchingArea?.name ?? null);
  };

  const getFallbackImage = (_category: string) => noImageImg;

  const openAddForm = () => {
    setEditingAddress(null);
    setAddForm({
      ...emptyForm,
      name: customer?.name ?? "",
      phone: customer?.phone ?? "",
      area: selectedCityArea?.name ?? "",
      cityArea: selectedCityArea?.name ?? "",
      city: selectedCityArea?.name ?? "",
    });
    setGeoFillStatus("idle");
    setGeoFillMessage("");
    setLocSearch("");
    setLocResults([]);
    setShowLocDropdown(false);
    locPlacesSessionTokenRef.current = null;
    setLocSearchFailed(false);
    setShowAddForm(true);
    setTimeout(() => locInputRef.current?.focus(), 250);
  };

  const openEditAddressForm = (address: CustomerAddress) => {
    const coordinates = getValidAddressCoordinates(address);
    setEditingAddress(address);
    setAddForm({
      ...emptyForm,
      name: address.name,
      phone: address.phone,
      building: address.building,
      street: address.street,
      area: address.area,
      cityArea: address.cityArea || address.area || address.city || "",
      city: address.city || address.cityArea || address.area || "",
      pincode: address.pincode || "",
      type: address.type,
      label: address.label,
      instructions: address.instructions,
      ...(coordinates ?? {}),
    });
    setGeoFillStatus("idle");
    setGeoFillMessage("");
    setLocSearch("");
    setLocResults([]);
    setShowLocDropdown(false);
    locPlacesSessionTokenRef.current = null;
    setLocSearchFailed(false);
    setShowAddForm(true);
  };

  const closeAddressForm = () => {
    setShowAddForm(false);
    setEditingAddress(null);
    setAddForm(emptyForm);
  };

  const handleAutoFillLocation = useCallback(async () => {
    if (!navigator.geolocation) {
      setGeoFillStatus("error");
      setGeoFillMessage("Your browser doesn't support location detection.");
      return;
    }
    setGeoFilling(true);
    setGeoFillStatus("idle");

    // Same geolocation options as the header location picker for consistent accuracy
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          const result = await reverseGeocodeCoordinates({ latitude, longitude });
          const address = getGoogleAddressParts(result?.addressComponents ?? []);
          const area = address.area || address.city;

          setAddForm(f => ({
            ...f,
            pincode: address.pincode || f.pincode,
            area: area || f.area,
            street: address.street || f.street,
          }));

          const filled = [area, address.pincode].filter(Boolean).join(", ");
          setGeoFillStatus("success");
          setGeoFillMessage(`Location detected: ${filled || "Please verify the fields below"}`);
        } catch {
          setGeoFillStatus("error");
          setGeoFillMessage("Google could not find address details for this location. Please fill them manually.");
        } finally {
          setGeoFilling(false);
        }
      },
      (err) => {
        setGeoFilling(false);
        setGeoFillStatus("error");
        setGeoFillMessage(
          err.code === err.PERMISSION_DENIED
            ? "Location access denied. Please allow it in your browser settings."
            : "Couldn't detect location. Please fill address manually."
        );
      },
      { timeout: 10000, maximumAge: 60000 }
    );
  }, []);

  const saveAddress = async () => {
    const validationError = validateCustomerAddressDraft(addForm, {
      cityAreas,
      isCityAreasLoading,
      cityAreasError,
    });
    if (validationError) {
      toast({
        title: validationError.title,
        description: validationError.description,
        variant: "destructive",
      });
      return;
    }
    const addressPayload = normalizeCustomerAddressDraft(addForm, cityAreas);
    if (!addressPayload) return;

    if (isGuestCheckout) {
      const addressForThisOrder = {
        ...addressPayload,
        id: editingAddress?.id ?? "guest-checkout",
      };
      setGuestAddress(addressForThisOrder);
      setSelectedAddressId(addressForThisOrder.id);
      setSelectedCityArea(addressPayload.cityArea ?? addressPayload.area);
      toast({
        title: "Delivery details ready",
        description: "This address will be used for this order and won’t be saved to an account.",
      });
      closeAddressForm();
      return;
    }

    setIsSavingAddress(true);
    try {
      const res = await fetch(
        editingAddress
          ? `/api/customer/me/addresses/${encodeURIComponent(editingAddress.id)}`
          : "/api/customer/me/addresses",
        {
          method: editingAddress ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(addressPayload),
        },
      );
      if (!res.ok) {
        const result = await res.json().catch(() => ({}));
        throw new Error(result.message || "Failed to save address");
      }
      const updated = await res.json();
      queryClient.setQueryData(["/api/customer/me"], updated);
      const savedAddress = editingAddress
        ? updated.addresses?.find((address: CustomerAddress) => address.id === editingAddress.id)
        : updated.addresses?.[updated.addresses.length - 1];
      if (savedAddress) setSelectedAddressId(savedAddress.id);
      setSelectedCityArea(addressPayload.cityArea ?? addressPayload.area);
      toast({ title: editingAddress ? "Address updated!" : "Address saved!" });
      closeAddressForm();
    } catch {
      toast({ title: "Could not save address. Please try again.", variant: "destructive" });
    } finally {
      setIsSavingAddress(false);
    }
  };

  const walletBalance = (customer as any)?.walletBalance ?? 0;
  const areaDeliveryCharge = items.some((item) => !item.isPreviewOnly)
    ? (selectedCityArea?.charge ?? 0)
    : 0;
  const rawTotal = totalPrice + areaDeliveryCharge;
  const afterCouponTotal = rawTotal - discountAmount;
  const walletDeduction = useWallet ? Math.min(walletBalance, afterCouponTotal) : 0;
  const finalTotal = afterCouponTotal - walletDeduction;
  const checkoutWasOpen = useRef(false);
  useEffect(() => {
    if (isCartOpen && !checkoutWasOpen.current && items.length > 0 && !isSuccess && !isProcessingPayment) {
      trackMeta("InitiateCheckout", { value: afterCouponTotal, currency: "INR", num_items: items.reduce((sum, item) => sum + item.quantity, 0) });
    }
    checkoutWasOpen.current = isCartOpen;
  }, [isCartOpen, items, afterCouponTotal, isSuccess, isProcessingPayment]);

  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if ((window as any).Razorpay) { resolve(true); return; }
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const buildOrderPayload = (selected: CustomerAddress, razorpayPaymentId?: string) => {
    const pincode = /^\d{6}$/.test(selected.pincode || "") ? selected.pincode : "";
    const fullAddress = [
      selected.building,
      selected.street,
      selected.area,
      pincode,
    ].filter(Boolean).join(", ");
    const selectedCoordinates = getValidAddressCoordinates(selected);
    const orderItems = items.map(i => ({
      productId: i.originalId ?? String(i.id),
      quantity: i.quantity,
      name: i.name,
      price: i.price,
      basePrice: i.basePrice ?? i.price,
      cityArea: selectedCityArea?.name ?? null,
      cityAreaCharge: 0,
      unit: i.unit ?? null,
      weightKgPerUnit: i.weightKgPerUnit ?? null,
      weightMinKgPerUnit: i.weightMinKgPerUnit ?? null,
      weightMaxKgPerUnit: i.weightMaxKgPerUnit ?? null,
      fishBatchId: i.fishBatchId ?? null,
      fishWeightKg: i.fishWeightKg ?? null,
      bulkOptionId: i.bulkOptionId ?? null,
      inventoryBatchId: i.inventoryBatchId ?? i.fishBatchId ?? null,
      batchNumber: i.batchNumber ?? null,
      pieces: i.pieces ?? null,
      serves: i.serves ?? null,
      imageUrl: i.imageUrl ?? null,
      cuttingMethods: i.cuttingMethods ?? [],
      addOns: (i.addOns ?? []).map(({ addOnProductId, quantity }) => ({
        addOnProductId,
        quantity,
      })),
      ...(i.offerId ? {
        offerId: i.offerId,
        offerName: i.offerName ?? null,
        offerSectionId: i.offerSectionId,
        offerSectionTitle: i.offerSectionTitle ?? null,
        offerCatalogPrice: i.offerCatalogPrice ?? null,
        offerEffectivePrice: i.offerEffectivePrice ?? null,
        offerIsFree: i.offerIsFree === true,
        offerWeightOptionId: i.offerWeightOptionId ?? null,
        offerWeightOption: i.offerWeightOption ?? null,
        offerCuttingOptionId: i.offerCuttingOptionId ?? null,
        offerCuttingOption: i.offerCuttingOption ?? null,
      } : {}),
      ...(i.isCombo ? {
        comboIncludes: (i.comboIncludes ?? []).map(({ availableCuttingMethods: _availableCuttingMethods, ...include }) => ({
          ...include,
          quantity: Number.isFinite(Number(include.quantity)) && Number(include.quantity) > 0
            ? Number(include.quantity)
            : 1,
          label: include.label ??
            liveProducts.find((product) => String(product.id) === String(include.productId))?.name ??
            "Combo item",
        })),
      } : {}),
    }));
    const slotCharge = 0;
    const subtotal = totalPrice;
    const deliveryDate = isPreorderCart
      ? getDateKey(selectedDeliveryDate)
      : currentDeliverySchedule.deliveryDate;

    const cashMode = paymentMethod === "online" ? "upi" : "cash";
    const paidAt = new Date().toISOString();
    const orderPayments: Array<{ mode: string; amount: number; reference: string; paidAt: string }> = [];
    if (walletDeduction > 0) {
      orderPayments.push({ mode: "wallet", amount: walletDeduction, reference: "", paidAt });
      if (finalTotal > 0) {
        orderPayments.push({ mode: cashMode, amount: finalTotal, reference: razorpayPaymentId ?? "", paidAt });
      }
    } else if (paymentMethod === "online") {
      orderPayments.push({ mode: "upi", amount: afterCouponTotal, reference: razorpayPaymentId ?? "", paidAt });
    } else {
      orderPayments.push({ mode: "cash", amount: afterCouponTotal, reference: "", paidAt });
    }

    const paidAmount = orderPayments
      .filter(p => p.mode !== "cash")
      .reduce((sum, p) => sum + p.amount, 0);
    const dueAmount = afterCouponTotal - paidAmount;
    const paymentStatus = paidAmount === 0 ? "unpaid" : paidAmount >= afterCouponTotal ? "paid" : "partial";

    return {
      customerName: selected.name || customer?.name || "",
      phone: selected.phone || customer?.phone || "",
      email: customer?.email ?? null,
      customerId: customer?.id ?? null,
      deliveryArea: selectedCityArea?.name ?? selected.area,
      cityArea: selectedCityArea?.name ?? null,
      cityAreaCharge: 0,
      address: fullAddress,
      deliveryAddressDetail: {
        _id: customer ? selected.id : null,
        name: selected.name,
        phone: selected.phone,
        building: selected.building,
        street: selected.street,
        area: selected.area,
        cityArea: selectedCityArea?.name ?? null,
        city: selectedCityArea?.name ?? null,
        pincode,
        type: selected.type,
        label: selected.label,
        instructions: selected.instructions,
        ...(selectedCoordinates ?? {}),
      },
      notes: orderNote.trim() || null,
      voiceNoteId: orderVoiceNoteId,
      items: orderItems,
      subtotal,
      discount: discountAmount,
      slotCharge,
      deliveryCharge: areaDeliveryCharge,
      total: afterCouponTotal,
      payments: orderPayments,
      paidAmount,
      dueAmount,
      paymentStatus,
      source: "online",
      attribution: getAttribution(),
      deliveryType: "delivery",
      orderType: isPreorderCart ? "preorder" : "normal",
      scheduleType: "standard",
      timeslotId: null,
      timeslotLabel: null,
      timeslotStart: null,
      timeslotEnd: null,
      deliveryDate,
      nextDayOrder: !isPreorderCart && currentDeliverySchedule.nextDayOrder,
      couponCode: appliedCoupon?.code ?? null,
      discountAmount: discountAmount > 0 ? discountAmount : null,
      paymentMode: finalTotal === 0 ? "wallet" : paymentMethod === "online" ? "upi" : "cash",
      hubDbName: selectedSubHub?.dbName ?? null,
    } as any;
  };

  const placeOrder = async () => {
    if (isVoiceNoteBusy) {
      toast({
        title: "Voice note still being saved",
        description: "Please wait for the recording to finish uploading before placing your order.",
        variant: "destructive",
      });
      return;
    }
    if (items.some((item) => item.isPreviewOnly)) {
      toast({
        title: "Order unavailable for these items",
        description: "Only items listed in the live catalog can be checked out. Remove these items to continue.",
        variant: "destructive",
      });
      return;
    }
    if (items.some((item) => item.offerSectionId && !item.offerId)) {
      toast({
        title: "Bulk offer changed",
        description: "Remove the outdated item and add it again from the current offer.",
        variant: "destructive",
      });
      return;
    }
    const invalidFreeOfferItem = items.find((item) =>
      item.offerIsFree === true &&
      !items.some((candidate) =>
        candidate.offerId === item.offerId &&
        candidate.offerIsFree !== true &&
        Number(candidate.offerEffectivePrice ?? candidate.basePrice ?? candidate.price) > 0,
      ),
    );
    if (invalidFreeOfferItem) {
      toast({
        title: "Add a paid bulk-offer product first",
        description: "A free item is available only with a paid product from the same offer.",
        variant: "destructive",
      });
      return;
    }
    const itemMissingCuttingMethod = items.flatMap((item) => {
      if (item.isCombo) {
        return (item.comboIncludes ?? [])
          .filter((include) => {
            const methods = include.availableCuttingMethods?.length
              ? include.availableCuttingMethods
              : liveProducts.find((product) => String(product.id) === String(include.productId))?.cuttingMethods ?? [];
            return methods.length > 0 &&
            !isValidCuttingMethodSelection(
              include.cuttingMethods ?? [],
              methods,
            );
          })
          .map((include) => ({
            name: include.label ?? "a combo product",
            comboName: item.name,
          }));
      }
      return item.availableCuttingMethods?.length &&
        !isValidCuttingMethodSelection(item.cuttingMethods ?? [], item.availableCuttingMethods)
        ? [{ name: item.name, comboName: null }]
        : [];
    })[0];
    if (itemMissingCuttingMethod) {
      toast({
        title: "Choose a cutting method",
        description: `Select one option for ${itemMissingCuttingMethod.name}${itemMissingCuttingMethod.comboName ? ` in ${itemMissingCuttingMethod.comboName}` : ""} before checkout.`,
        variant: "destructive",
      });
      return;
    }
    if (isCityAreasLoading || cityAreasError) {
      toast({
        title: isCityAreasLoading ? "Loading delivery areas" : "Delivery areas unavailable",
        description: cityAreasError ?? "Please wait and try again.",
        variant: "destructive",
      });
      return;
    }
    if (!selectedCityArea) {
      toast({
        title: "Select a delivery Area/City",
        description: "Choose an active area to confirm current product prices.",
        variant: "destructive",
      });
      return;
    }
    const selected = savedAddresses.find(a => a.id === activeAddressId);
    if (!selected) return;
    if (!/^\d{6}$/.test(selected.pincode || "")) {
      toast({
        title: "Add a valid 6-digit pincode",
        description: "Update the selected delivery address before placing your order.",
        variant: "destructive",
      });
      return;
    }
    const stockCheckItems = getStockCheckItems(items);
    const plannedOrderPayload = buildOrderPayload(selected);
    pendingDeliveryDateRef.current = plannedOrderPayload.deliveryDate ?? null;
    const isUpiCheckout = paymentMethod === "online" && finalTotal > 0;
    if (isUpiCheckout && isHubReady && !isPreorderCart) {
      setIsProcessingPayment(true);
      try {
        // Check inventory before other checkout validation so an unavailable item
        // is explained in the cart as soon as Pay via UPI is tapped.
        const stockResult = await checkCheckoutStock(stockCheckItems, selectedSubHub?.dbName);
        if (!stockResult.inStock) {
          openStockIssueDialog(stockResult);
          queryClient.invalidateQueries({ queryKey: ["/api/products"] });
          setIsProcessingPayment(false);
          return;
        }
      } catch (stockError: any) {
        setIsProcessingPayment(false);
        toast({
          title: "Could not check current stock",
          description: stockError?.message || "Please try again before paying.",
          variant: "destructive",
        });
        return;
      }
      setIsProcessingPayment(false);
    }
    if (isPreorderCart) {
      if (!firstValidPreorderDate) {
        toast({
          title: "No common preorder date is available",
          description: "These products have different preorder availability. Please remove an item or return to the cart.",
          variant: "destructive",
        });
        return;
      }
      if (!isPreorderDateSelectable(selectedDeliveryDate)) {
        setSelectedDeliveryDate(firstValidPreorderDate);
        toast({
          title: "Please choose an available preorder date",
          description: "The selected date is not available for every preorder item.",
          variant: "destructive",
        });
        return;
      }
    }
    // Don't submit until the selected hub is ready; this also prevents the server
    // from receiving an order without its applicable area list.
    if (!isHubReady) {
      toast({ title: "Still loading delivery details, please try again in a moment", variant: "destructive" });
      return;
    }

    // Wallet covers entire total — place order directly, no payment method needed
    if (finalTotal === 0) {
      createOrder(plannedOrderPayload, {
        onSuccess: (order) => {
          trackPurchase(order);
          setSuccessDeliveryDate(order.deliveryDate ?? plannedOrderPayload.deliveryDate ?? null);
          setIsSuccess(true);
          clearCart();
          setUseWallet(false);
        },
        onError: (err: any) => {
          toast({ title: err?.message || "Could not place order. Please try again.", variant: "destructive" });
        },
      });
      return;
    }

    // COD flow: place order directly
    if (paymentMethod === "cod") {
      createOrder(plannedOrderPayload, {
        onSuccess: (order) => {
          trackPurchase(order);
          setSuccessDeliveryDate(order.deliveryDate ?? plannedOrderPayload.deliveryDate ?? null);
          setIsSuccess(true);
          clearCart();
          setUseWallet(false);
        },
        onError: (err: any) => {
          toast({ title: err?.message || "Could not place order. Please try again.", variant: "destructive" });
        },
      });
      return;
    }

    if (onlineGateway === "phonepe") {
      setIsProcessingPayment(true);
      try {
        const response = await fetch("/api/phonepe/create-payment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            amount: finalTotal,
            orderPayload: plannedOrderPayload,
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (result.code === "STOCK_UNAVAILABLE") {
            openStockIssueDialog({
              inStock: false,
              unavailableItems: result.unavailableItems ?? [],
            });
            queryClient.invalidateQueries({ queryKey: ["/api/products"] });
          } else {
            toast({
              title: result.message || "Could not start PhonePe checkout.",
              variant: "destructive",
            });
          }
          setIsProcessingPayment(false);
          setIsCartOpen(true);
          return;
        }
        if (!result.redirectUrl) {
          throw new Error("PhonePe did not provide a checkout link.");
        }
        pendingDeliveryDateRef.current =
          result.deliveryDate ?? plannedOrderPayload.deliveryDate ?? null;
        window.location.assign(result.redirectUrl);
      } catch (error: any) {
        setIsProcessingPayment(false);
        setIsCartOpen(true);
        toast({
          title: error?.message || "Could not start PhonePe checkout.",
          variant: "destructive",
        });
      }
      return;
    }

    // UPI flow: go through Razorpay
    setIsProcessingPayment(true);

    // Close the drawer BEFORE opening Razorpay so its Sheet backdrop doesn't sit on top
    // and intercept touch events on the Razorpay bottom sheet (mobile bug).
    // We will force it back open when payment succeeds to show the success screen.
    setIsCartOpen(false);
    // Give the Sheet close animation time to complete before Razorpay opens
    await new Promise((r) => setTimeout(r, 320));
    try {
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        toast({ title: "Payment gateway unavailable. Please try again.", variant: "destructive" });
        setIsProcessingPayment(false);
        setIsCartOpen(true);
        return;
      }

      // Build the pre-payment payload now (before the modal) so the server can store
      // it as a pending checkout. The webhook uses this to reconstruct the order if
      // the browser closes before the client-side handler fires.
      const pendingOrderPayload = buildOrderPayload(selected);
      pendingDeliveryDateRef.current = pendingOrderPayload.deliveryDate ?? null;

      const res = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: finalTotal, orderPayload: pendingOrderPayload }),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        const stockUnavailable = errorData?.code === "STOCK_UNAVAILABLE";
        if (stockUnavailable) {
          openStockIssueDialog({
            inStock: false,
            unavailableItems: errorData?.unavailableItems ?? [],
          });
          queryClient.invalidateQueries({ queryKey: ["/api/products"] });
        } else {
          toast({
            title: errorData?.message || "Could not initiate payment. Please try again.",
            variant: "destructive",
          });
        }
        setIsProcessingPayment(false);
        setIsCartOpen(true);
        return;
      }
      const {
        order_id,
        amount: rzpAmount,
        currency,
        cancel_token: cancelToken,
        deliveryDate: authoritativeDeliveryDate,
      } = await res.json();
      if (!order_id || !cancelToken) {
        throw new Error("The payment session could not be prepared.");
      }
      pendingRzpOrderIdRef.current = order_id;
      pendingRzpCancelTokenRef.current = cancelToken;
      pendingSelectedAddressRef.current = selected;
      pendingDeliveryDateRef.current =
        authoritativeDeliveryDate ?? pendingDeliveryDateRef.current;

      // Recheck after the Razorpay order is prepared and immediately before
      // opening its payment UI, closing the small race after the initial tap check.
      if (!isPreorderCart) {
        let latestStock: StockCheckResult;
        try {
          latestStock = await checkCheckoutStock(stockCheckItems, selectedSubHub?.dbName);
        } catch (stockError: any) {
          void requestPendingRazorpayOrderCleanup(order_id, cancelToken);
          pendingRzpOrderIdRef.current = null;
          pendingRzpCancelTokenRef.current = null;
          pendingSelectedAddressRef.current = null;
          toast({
            title: "Could not check current stock",
            description: stockError?.message || "Please try again before paying.",
            variant: "destructive",
          });
          setIsProcessingPayment(false);
          setIsCartOpen(true);
          return;
        }
        if (!latestStock.inStock) {
          void requestPendingRazorpayOrderCleanup(order_id, cancelToken);
          pendingRzpOrderIdRef.current = null;
          pendingRzpCancelTokenRef.current = null;
          pendingSelectedAddressRef.current = null;
          openStockIssueDialog(latestStock);
          queryClient.invalidateQueries({ queryKey: ["/api/products"] });
          setIsProcessingPayment(false);
          setIsCartOpen(true);
          return;
        }
      }

      const options = {
        key: import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: rzpAmount,
        currency,
        name: "Fresh Stock Xchange",
        description: "Fresh seafood & meat delivery",
        order_id,
        prefill: {
          name: selected.name || customer?.name || "",
          contact: `91${selected.phone || customer?.phone || ""}`,
          email: customer?.email || "",
        },
        handler: async (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
          // Claim the order-creation slot atomically (no `await` before this point)
          // in case the visibilitychange UPI-resume poll already claimed it first.
          if (orderClaimedRef.current) {
            console.warn("[checkout] Razorpay handler fired after order already claimed by the UPI-resume flow; skipping duplicate order.");
            setIsProcessingPayment(false);
            return;
          }
          orderClaimedRef.current = true;
          const cleanupToken = pendingRzpCancelTokenRef.current;
          updateRazorpayOpen(false);
          razorpayInstanceRef.current = null;
          // Mark as succeeded and clear pending UPI refs so the visibilitychange listener doesn't double-process
          paymentSucceededRef.current = true;
          pendingRzpOrderIdRef.current = null;
          pendingRzpCancelTokenRef.current = null;
          pendingSelectedAddressRef.current = null;
          try {
            const verifyRes = await fetch("/api/razorpay/verify-payment", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const verifyData = await verifyRes.json();
            if (!verifyData.verified) {
              paymentSucceededRef.current = false;
              const cleanup = await requestPendingRazorpayOrderCleanup(
                response.razorpay_order_id,
                cleanupToken,
                { paymentId: response.razorpay_payment_id },
              );
              if (cleanup !== "completed") {
                toast({ title: "Payment verification failed. Contact support.", variant: "destructive" });
              }
              setIsProcessingPayment(false);
              return;
            }
            createOrder({ ...buildOrderPayload(selected, response.razorpay_payment_id), razorpayOrderId: order_id }, {
              onSuccess: showRazorpaySuccess,
              onError: (err: any) => {
                paymentSucceededRef.current = false;
                updateRazorpayOpen(false);
                razorpayInstanceRef.current = null;
                setIsProcessingPayment(false);
                setIsCartOpen(true);
                toast({ title: err?.message || "Could not place order. Please try again.", variant: "destructive" });
              },
            });
          } catch {
            paymentSucceededRef.current = false;
            const cleanup = await requestPendingRazorpayOrderCleanup(
              response.razorpay_order_id,
              cleanupToken,
              { paymentId: response.razorpay_payment_id },
            );
            if (cleanup !== "completed") {
              toast({ title: "Payment failed. Please contact support.", variant: "destructive" });
            }
            setIsProcessingPayment(false);
          }
        },
        modal: {
          ondismiss: () => {
            updateRazorpayOpen(false);
            razorpayInstanceRef.current = null;
            // Suppress if payment already succeeded OR if we're actively polling after returning from a UPI app
            if (paymentSucceededRef.current || returningFromUpiRef.current) return;
            // User closed the modal — treat as cancellation and reset state
            const cancelledOrderId = pendingRzpOrderIdRef.current;
            const cleanupToken = pendingRzpCancelTokenRef.current;
            pendingRzpOrderIdRef.current = null;
            pendingRzpCancelTokenRef.current = null;
            pendingSelectedAddressRef.current = null;
            setIsProcessingPayment(false);
            setIsCartOpen(true);
            void requestPendingRazorpayOrderCleanup(cancelledOrderId, cleanupToken, { reason: "abandoned" }).then((result) => {
              if (result === "processing") {
                toast({ title: "Payment is still processing. We'll update your order shortly." });
              } else if (result === "failed") {
                toast({ title: "Payment failed. The order is recorded as failed.", variant: "destructive" });
              } else if (result !== "completed") {
                toast({ title: "Payment cancelled", variant: "destructive" });
              }
            });
          },
        },
        theme: { color: "#364F9F" },
      };

      // Store order details before opening so the visibilitychange listener can
      // recover payment completion when the user returns from GPay / PhonePe
      pendingRzpOrderIdRef.current = order_id;
      pendingRzpCancelTokenRef.current = cancelToken;
      pendingSelectedAddressRef.current = selected;
      orderClaimedRef.current = false;

      const rzp = new (window as any).Razorpay(options);
      rzp.on("payment.failed", (response: any) => {
        const failedOrderId = pendingRzpOrderIdRef.current;
        const failedCancelToken = pendingRzpCancelTokenRef.current;
        const failedPaymentId =
          response?.error?.metadata?.payment_id ??
          response?.error?.metadata?.paymentId ??
          response?.error?.payment_id ??
          null;
        void requestPendingRazorpayOrderCleanup(
          failedOrderId,
          failedCancelToken,
          { reason: "failed", paymentId: failedPaymentId },
        ).then((result) => {
          if (result === "failed" || result === "cancelled") {
            handlePendingRazorpayFailure(
              result === "failed"
                ? "Payment failed. The order is recorded as failed; you can try again."
                : "Payment failed. You can try again.",
            );
          } else if (result === "processing") {
            toast({ title: "Payment is still processing. We'll update your order shortly." });
          }
        });
      });
      razorpayInstanceRef.current = rzp;
      updateRazorpayOpen(true);
      rzp.open();
    } catch {
      const cleanup = await requestPendingRazorpayOrderCleanup(
        pendingRzpOrderIdRef.current,
        pendingRzpCancelTokenRef.current,
      );
      if (cleanup !== "completed") {
        toast({ title: "Payment failed. Please try again.", variant: "destructive" });
      }
      updateRazorpayOpen(false);
      razorpayInstanceRef.current = null;
      pendingRzpOrderIdRef.current = null;
      pendingRzpCancelTokenRef.current = null;
      pendingSelectedAddressRef.current = null;
      setIsProcessingPayment(false);
      setIsCartOpen(true);
    }
  };

  // Preload Razorpay script as soon as cart opens so it's ready instantly when user clicks Pay
  useEffect(() => {
    if (isCartOpen && !(window as any).Razorpay) {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      document.body.appendChild(script);
    }
  }, [isCartOpen]);

  // Keep the server informed while Razorpay is open. Hidden tabs pause the
  // watchdog briefly so switching to a UPI app is not mistaken for abandonment.
  useEffect(() => {
    if (!isRazorpayOpen) return;
    const orderId = pendingRzpOrderIdRef.current;
    const cancelToken = pendingRzpCancelTokenRef.current;
    if (!orderId || !cancelToken) return;

    let stopped = false;
    let visibilitySequence = 0;
    const sendHeartbeat = async () => {
      if (stopped) return;
      const sequence = ++visibilitySequence;
      try {
        const response = await fetch("/api/razorpay/checkout-heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpayOrderId: orderId,
            cancelToken,
            visibility: "visible",
            visibilitySequence: sequence,
          }),
        });
        if (!response.ok) return;
        const result = await response.json().catch(() => ({}));
        if (stopped) return;
        if (result.result === "completed") {
          showRazorpaySuccess(result.order);
        } else if (result.result === "failed") {
          handlePendingRazorpayFailure(
            "Payment was not completed. The order is recorded as failed; you can try again.",
          );
        }
      } catch {
        // The server watchdog remains authoritative if a heartbeat is lost.
      }
    };
    const sendBackgroundSignal = () => {
      if (stopped) return;
      const body = JSON.stringify({
        razorpayOrderId: orderId,
        cancelToken,
        visibility: "hidden",
        visibilitySequence: ++visibilitySequence,
      });
      const payload = new Blob([body], { type: "application/json" });
      try {
        if (navigator.sendBeacon?.("/api/razorpay/checkout-heartbeat", payload)) return;
      } catch {
        // Fall through to a keepalive request where Beacon is unavailable.
      }
      void fetch("/api/razorpay/checkout-heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        sendBackgroundSignal();
      } else {
        void sendHeartbeat();
      }
    };

    if (document.visibilityState === "hidden") sendBackgroundSignal();
    else void sendHeartbeat();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void sendHeartbeat();
    }, 15_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isRazorpayOpen, showRazorpaySuccess, handlePendingRazorpayFailure]);

  // A document lifecycle event is different from visibilitychange: switching
  // to UPI or another app only backgrounds the page; closing it signals
  // abandonment immediately. The server still verifies payment before failing.
  useEffect(() => {
    let sent = false;
    const signalAbandonment = () => {
      if (sent || !razorpayOpenRef.current || paymentSucceededRef.current) return;
      const orderId = pendingRzpOrderIdRef.current;
      const cancelToken = pendingRzpCancelTokenRef.current;
      if (!orderId || !cancelToken) return;
      sent = true;

      const body = JSON.stringify({
        razorpayOrderId: orderId,
        cancelToken,
        reason: "abandoned",
      });
      const payload = new Blob([body], { type: "application/json" });
      try {
        if (navigator.sendBeacon?.("/api/razorpay/cancel-order", payload)) return;
      } catch {
        // Fall through to a keepalive request where Beacon is unavailable.
      }
      void fetch("/api/razorpay/cancel-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    };
    const handlePageHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      signalAbandonment();
    };

    window.addEventListener("beforeunload", signalAbandonment);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("beforeunload", signalAbandonment);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  // Keep availability current for every item in the cart, even when the drawer
  // is closed. Pause stock polling once the Razorpay checkout is open or payment
  // is pending, including while the customer switches to an external UPI app.
  useEffect(() => {
    const stockCheckItems = getStockCheckItems(items);
    const orderableItems = items.filter((item) => !item.isPreviewOnly);
    if (items.length === 0 || stockCheckItems.length === 0) {
      setCartStockWarnings((current) =>
        Object.keys(current).length === 0 ? current : {},
      );
      setStockIssueRows([]);
      setIsStockIssueDialogOpen(false);
      return;
    }
    if (!isHubReady || !selectedSubHub?.dbName) {
      setCartStockWarnings((current) =>
        Object.keys(current).length === 0 ? current : {},
      );
      setStockIssueRows([]);
      setIsStockIssueDialogOpen(false);
      return;
    }
    if (
      isRazorpayOpen ||
      pendingRzpOrderIdRef.current ||
      (paymentSucceededRef.current && isProcessingPayment)
    ) return;

    let stopped = false;
    const hubDbName = selectedSubHub.dbName;

    const pollCartStock = async () => {
      if (
        stopped ||
        razorpayOpenRef.current ||
        pendingRzpOrderIdRef.current ||
        cartStockCheckInFlightRef.current
      ) return;
      cartStockCheckInFlightRef.current = true;
      try {
        const result = await checkCheckoutStock(stockCheckItems, hubDbName);
        if (
          stopped ||
          razorpayOpenRef.current ||
          pendingRzpOrderIdRef.current ||
          paymentSucceededRef.current
        ) return;

        const nextWarnings = getCartStockWarnings(orderableItems, result);
        // Background stock refreshes update inline warnings only. Reserve the
        // blocking dialog for an explicit checkout attempt, so a shopper can
        // adjust quantities without being interrupted by a popup.
        setCartStockWarnings((current) =>
          areStockWarningsEqual(current, nextWarnings) ? current : nextWarnings,
        );
        if (isStockIssueDialogOpen) {
          if (Object.keys(nextWarnings).length > 0) {
            setStockIssueRows(getCartStockIssueRows(orderableItems, result));
          } else {
            setStockIssueRows([]);
            setIsStockIssueDialogOpen(false);
          }
        }
      } catch (error) {
        if (!stopped) {
          console.warn("[cart] Could not refresh cart stock:", error);
        }
      } finally {
        cartStockCheckInFlightRef.current = false;
      }
    };

    const timer = window.setInterval(pollCartStock, 5_000);
    document.addEventListener("visibilitychange", pollCartStock);
    window.addEventListener("focus", pollCartStock);
    void pollCartStock();

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", pollCartStock);
      window.removeEventListener("focus", pollCartStock);
    };
  }, [items, isHubReady, selectedSubHub?.dbName, isRazorpayOpen, isStockIssueDialogOpen, isProcessingPayment]);

  // Mobile UPI return: when the user comes back from GPay/PhonePe/etc., the browser
  // fires visibilitychange. We poll our backend to check if payment completed, then
  // finish the order flow so the user sees the success animation.
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (
        document.visibilityState !== "visible" ||
        !pendingRzpOrderIdRef.current ||
        paymentSucceededRef.current
      ) return;

      const orderId = pendingRzpOrderIdRef.current;
      const selected = pendingSelectedAddressRef.current;
      if (!selected) return;

      // Flag we're checking so ondismiss doesn't show a false "Payment cancelled" toast
      returningFromUpiRef.current = true;

      // Give Razorpay a moment to settle before querying
      await new Promise((r) => setTimeout(r, 1500));

      try {
        const statusRes = await fetch(`/api/razorpay/order-status/${orderId}`);
        const statusData = await statusRes.json();

        if (!statusData.paid) {
          returningFromUpiRef.current = false;
          return; // Payment not complete yet — user may still be in UPI app
        }

        // Payment confirmed server-side — mark as succeeded and place the order.
        // Same guard as placeOrder(): don't build the payload with a possibly-stale/
        // unresolved area price if the hub configuration isn't loaded (e.g. the
        // app was fully reloaded while the user was away in the UPI app).
        if (!isHubReady) {
          console.warn("[checkout] UPI resume: hub config not ready yet, deferring order creation.");
          returningFromUpiRef.current = false;
          return;
        }

        // Claim the order-creation slot atomically (no `await` before this point)
        // in case Razorpay's own `handler` callback already claimed it first.
        if (orderClaimedRef.current) {
          console.warn("[checkout] UPI resume: order already claimed by the Razorpay handler; skipping duplicate order.");
          returningFromUpiRef.current = false;
          return;
        }
        orderClaimedRef.current = true;
        paymentSucceededRef.current = true;
        pendingRzpOrderIdRef.current = null;
        pendingRzpCancelTokenRef.current = null;
        updateRazorpayOpen(false);

        createOrder({ ...buildOrderPayload(selected, statusData.paymentId), razorpayOrderId: orderId }, {
          onSuccess: showRazorpaySuccess,
          onError: (err: any) => {
            paymentSucceededRef.current = false;
            updateRazorpayOpen(false);
            razorpayInstanceRef.current = null;
            returningFromUpiRef.current = false;
            setIsProcessingPayment(false);
            setIsCartOpen(true);
            toast({ title: err?.message || "Could not place order. Please try again.", variant: "destructive" });
          },
        });
      } catch {
        returningFromUpiRef.current = false;
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [createOrder, buildOrderPayload, clearCart, setIsCartOpen, setUseWallet, toast, isHubReady, showRazorpaySuccess]);

  // Safety net: always clear the cart when the success screen is shown,
  // regardless of whether the mutation onSuccess callback fires.
  useEffect(() => {
    if (items.length === 0) {
      setOrderNote("");
      setOrderVoiceNoteId(null);
      setIsVoiceNoteBusy(false);
    }
    if (isSuccess) {
      clearCart();
      setUseWallet(false);
    }
  }, [isSuccess, items.length]);

  const handleClose = (open: boolean) => {
    if (!open && isSuccess) setTimeout(() => setIsSuccess(false), 300);
    setIsCartOpen(open);
  };

  const savedTotal = items.reduce((acc, item) => {
    const original = item.originalPrice ?? 0;
    const discount = original > item.price ? (original - item.price) * item.quantity : 0;
    return acc + discount;
  }, 0);

  return (
    <>
      <Sheet open={isCartOpen} onOpenChange={handleClose}>
        <SheetContent className={`cart-side-panel !w-screen !max-w-none lg:!w-[420px] flex h-full flex-col overflow-hidden border-0 bg-white p-0 font-sans text-foreground [&>button]:right-4 [&>button]:top-3 [&>button]:opacity-100 [&>button]:rounded-full ${isSuccess ? "[&>button]:hidden" : ""}`}>
          {isSuccess ? (
            <div className="relative flex flex-col items-center justify-start h-full p-6 text-center overflow-hidden">
              <div className="pointer-events-none absolute inset-0 z-0">
                <Lottie animationData={confettiAnim} loop autoplay style={{ width: "100%", height: "100%" }} />
              </div>
              <div className="relative z-10 mt-4 mb-8">
                <FreshStockXchangeLogo className="h-16 w-20" />
              </div>
              <div className="relative z-10 w-40 h-40 -mb-2">
                <Lottie
                  animationData={orderSuccessAnim}
                  loop={false}
                  autoplay
                  style={{ width: "100%", height: "100%" }}
                  onComplete={() => {
                    setIsCartOpen(false);
                    setTimeout(() => {
                      setIsSuccess(false);
                      navigate(customer ? "/profile?tab=orders" : "/");
                    }, 300);
                  }}
                />
              </div>
              <h2 className="relative z-10 text-2xl font-bold text-foreground mb-2">Order Placed!</h2>
              <p className="relative z-10 text-muted-foreground text-base mb-8 max-w-[260px]">
                Thank you! We'll contact you shortly to confirm your delivery.
              </p>
              {successDeliveryDate && (
                <div
                  className="relative z-10 mb-6 rounded-xl border border-[#e6c7a9] bg-white px-4 py-3 text-[#542813]"
                  data-testid="order-confirmation-delivery-date"
                >
                  <p className="text-xs font-semibold text-[#80634e]">Scheduled delivery</p>
                  <p className="mt-0.5 text-base font-bold">
                    {formatIndiaDateLabel(successDeliveryDate)}
                  </p>
                </div>
              )}
              <Button
                onClick={() => {
                  setIsCartOpen(false);
                  setTimeout(() => {
                    setIsSuccess(false);
                    navigate(customer ? "/profile?tab=orders" : "/");
                  }, 300);
                }}
                size="lg"
                className="relative z-10 w-full max-w-[220px] !rounded-full font-semibold bg-orange-500 text-white hover:bg-orange-600 shadow-lg shadow-orange-500/20"
              >
                {customer ? "View My Orders" : "Continue shopping"}
              </Button>
            </div>
          ) : (
            <>
              <SheetHeader className="footer-wood-bg px-5 py-3 border-b border-slate-200 sticky top-0 z-10">
                <SheetTitle className="mx-auto flex w-full max-w-7xl items-center gap-2 text-lg font-bold text-foreground">
                  <img src={headerCartImg} alt="" className="w-5 h-5 object-contain opacity-80" />
                  <span className="lg:hidden">
                    My Cart ({items.length} {items.length === 1 ? "item" : "items"})
                  </span>
                  <span className="hidden lg:inline">Order Summary</span>
                </SheetTitle>
              </SheetHeader>

              {items.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-muted-foreground">
                  <div className="w-44 h-44 -mb-2">
                    <Lottie animationData={emptyCartBagAnim} loop autoplay style={{ width: "100%", height: "100%" }} />
                  </div>
                  <p className="text-lg font-semibold text-foreground">Your cart is empty</p>
                  <p className="text-sm mt-1 mb-6">Add some fresh items to get started</p>
                  <Button variant="outline" onClick={() => setIsCartOpen(false)} className="rounded-xl">
                    Continue Browsing
                  </Button>
                </div>
              ) : (
                <div className="flex-1 flex flex-col overflow-hidden bg-slate-50">
                  <div className="flex-1 overflow-y-auto scrollbar-hide">
                    <div className="cart-content-grid">
                    <div className="cart-items-column">
                    {(savedTotal + discountAmount) > 0 && (
                      <div className="mx-4 -mt-2 -mb-2 flex items-center justify-center px-2">
                        <div className="w-12 h-12 -mr-1 overflow-hidden flex items-center justify-center shrink-0">
                          <Lottie
                            animationData={popperAnim}
                            loop
                            autoplay
                            style={{ width: 96, height: 96 }}
                          />
                        </div>
                        <p className="text-sm font-semibold leading-tight">
                          <span style={{ color: "#C8651B" }}>Congratulations!</span>
                          <span style={{ color: "#7B3A14" }}> You've saved ₹{savedTotal + discountAmount}</span>
                        </p>
                      </div>
                    )}

                     <div className="px-4 pt-4 space-y-3">
                      {items.map(item => (
                        <div key={item.id} className="overflow-hidden rounded-2xl border border-[#e6c7a9] bg-white shadow-[0_3px_10px_rgba(82,39,15,.07)]" data-testid={`cart-item-${item.id}`}>
                          <div className="flex items-center gap-3 p-3">
                            <div className="w-20 h-20 overflow-hidden flex-shrink-0 rounded-xl border border-[#f0dfcf]">
                              {item.isCombo && item.imageUrl ? (
                                <img src={resolveProductImageUrl(item.imageUrl) ?? undefined} alt={item.name} className="w-full h-full object-cover" />
                              ) : item.isCombo && item.comboImages && item.comboImages.length > 0 ? (
                                (() => {
                                  const imgs = item.comboImages!;
                                  const n = Math.min(imgs.length, 3);
                                  const slotPct = 100 / n;
                                  const widthPct = n === 1 ? 100 : slotPct + slotPct * 0.5;
                                  return (
                                    <div className="relative w-full h-full overflow-hidden">
                                      {imgs.slice(0, n).map((img, i) => (
                                        <div
                                          key={i}
                                          className="absolute top-0 bottom-0"
                                          style={{ left: `${i * slotPct}%`, width: `${widthPct}%`, zIndex: i }}
                                        >
                                          <img src={resolveProductImageUrl(img) ?? undefined} alt="" className="w-full h-full object-cover" />
                                          {i < n - 1 && (
                                            <div className="absolute top-0 right-0 bottom-0 w-4 bg-gradient-to-r from-transparent to-black/20" />
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  );
                                })()
                              ) : (
                                <img src={resolveProductImageUrl(item.imageUrl) || getFallbackImage(item.category)} alt={item.name} className="w-full h-full object-cover" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <h4 className="font-bold text-[#542813] text-sm truncate">{item.name}</h4>
                              <p className="text-xs font-medium text-[#8b6a53]">{item.unit}</p>
                              {item.offerId && (
                                <p className="mt-1 text-[11px] font-semibold text-[#1B324D]">
                                  {item.offerIsFree ? "Free item" : "Bulk offer"} · {item.offerName ?? "Offer"}
                                </p>
                              )}
                              {item.offerWeightOption && (
                                <p className="mt-1 text-[11px] leading-snug text-[#1B324D]">
                                  Offer weight: {item.offerWeightOption.weight}
                                  {" · "}
                                  {item.offerIsFree
                                    ? "Free"
                                    : `₹${formatStorePrice(item.offerWeightOption.price)}`}
                                </p>
                              )}
                              {item.offerSectionId && !item.offerId && (
                                <p className="mt-1 text-[11px] font-semibold text-amber-700">
                                  Offer changed — remove and add it again
                                </p>
                              )}
                              {item.offerCuttingOption && (
                                <p className="mt-1 text-[11px] leading-snug text-[#7B3A14]">
                                  Offer cutting: {item.offerCuttingOption.name}
                                  {item.offerCuttingOption.price > 0
                                    ? ` (+₹${formatStorePrice(item.offerCuttingOption.price)})`
                                    : ""}
                                </p>
                              )}
                              {(item.offerWeightOption?.pieces ||
                                item.offerWeightOption?.serves ||
                                item.pieces ||
                                item.serves) && (
                                <p className="mt-1 text-[11px] leading-snug text-[#80634e]">
                                  {(item.offerWeightOption?.pieces ?? item.pieces) &&
                                    `Pieces: ${formatProductMetadataValue(item.offerWeightOption?.pieces ?? item.pieces, "Pieces")}`}
                                  {(item.offerWeightOption?.pieces ?? item.pieces) &&
                                    (item.offerWeightOption?.serves ?? item.serves) ? " · " : ""}
                                  {(item.offerWeightOption?.serves ?? item.serves) &&
                                    `Serves: ${formatProductMetadataValue(item.offerWeightOption?.serves ?? item.serves, "Serves")}`}
                                </p>
                              )}
                              {item.cuttingMethods?.length ? (
                                <p className="mt-1 text-[11px] leading-snug text-[#7B3A14]">
                                  Cutting: {item.cuttingMethods.join(", ")}
                                </p>
                              ) : null}
                              {!item.isCombo &&
                              item.availableCuttingMethods?.length &&
                              item.cuttingMethods?.length !== 1 ? (
                                <div className="mt-2">
                                  <p className="mb-1 text-[11px] font-semibold text-[#80634e]">
                                    Cutting method (required)
                                  </p>
                                  <CuttingMethodSelector
                                    compact
                                    methods={item.availableCuttingMethods}
                                    selectedMethods={item.cuttingMethods ?? []}
                                    onChange={(methods) => updateCuttingMethods(item.id, methods)}
                                    title="Edit cutting method"
                                  />
                                </div>
                              ) : null}
                              {item.isCombo && item.comboIncludes?.map((include, includeIndex) => {
                                const cuttingOptions = include.availableCuttingMethods?.length
                                  ? include.availableCuttingMethods
                                  : liveProducts.find((product) => String(product.id) === String(include.productId))?.cuttingMethods ?? [];
                                const selectedMethods = include.cuttingMethods ?? [];
                                const hasRequiredSelection = cuttingOptions.length === 0 ||
                                  isValidCuttingMethodSelection(selectedMethods, cuttingOptions);
                                return (
                                  <div
                                    key={`${include.productId}:${includeIndex}`}
                                    className="mt-3 border-t border-[#ead9c8] pt-2"
                                  >
                                    <p className="mb-1 text-[11px] font-semibold text-[#80634e]">
                                      {include.label ?? "Combo product"}
                                    </p>
                                    {selectedMethods.length > 0 ? (
                                      <p className="text-[11px] text-[#7B3A14]">
                                        Cutting: {selectedMethods.join(", ")}
                                      </p>
                                    ) : cuttingOptions.length > 0 && !hasRequiredSelection ? (
                                      <p className="text-[11px] text-destructive">
                                        Cutting choice missing. Remove and add this combo again from its detail page.
                                      </p>
                                    ) : null}
                                  </div>
                                );
                              })}
                              {cartStockWarnings[item.id] && (
                                <p
                                  className="mt-1 text-[11px] font-semibold text-destructive"
                                  role="status"
                                  data-testid={`stock-warning-${item.id}`}
                                >
                                  {cartStockWarnings[item.id]}
                                </p>
                              )}
                               {item.isPreorderCheckout && (
                                  <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-[#7B3A14]">
                                    <p className="font-bold" data-testid={`preorder-label-${item.id}`}>
                                      Preorder · delivery {item.preorderDeliveryDate
                                        ? formatIndiaDateLabel(item.preorderDeliveryDate)
                                        : "date to be selected"}
                                    </p>
                                    <p data-testid={`availability-${item.id}`}>
                                      {formatPreorderAvailability(item)}
                                    </p>
                                  </div>
                               )}
                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-sm font-bold text-[#a84d12]">₹{item.price}</span>
                                {!item.isCombo && item.originalPrice && item.originalPrice > item.price && (
                                  <>
                                    <span className="text-xs text-muted-foreground line-through">₹{item.originalPrice}</span>
                                    <span className="text-[10px] font-semibold text-emerald-600">{Math.round((1 - item.price / item.originalPrice) * 100)}% off</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 bg-[#fff8f0] rounded-full px-2 py-1 border border-[#e6c7a9]">
                              <button className="h-6 w-6 rounded-full hover:bg-white flex items-center justify-center text-[#7b3a14]" onClick={() => updateQuantity(item.id, item.quantity - 1)} data-testid={`button-decrease-${item.id}`}>
                                {item.quantity === 1
                                  ? <img src={iconBinImg} alt="Remove" className="w-3 h-3 object-contain" style={{ filter: "brightness(0)" }} />
                                  : <Minus className="w-3 h-3 text-[#7b3a14]" />}
                              </button>
                              <span className="text-sm font-bold w-5 text-center">{item.quantity}</span>
                              <button
                                className="h-6 w-6 rounded-full hover:bg-white flex items-center justify-center text-[#7b3a14] disabled:opacity-30 disabled:cursor-not-allowed"
                                onClick={() => updateQuantity(item.id, item.quantity + 1)}
                                disabled={item.quantity >= computeMaxQty(item)}
                                data-testid={`button-increase-${item.id}`}
                              >
                                <Plus className="w-3 h-3 text-[#7b3a14]" />
                              </button>
                            </div>
                          </div>
                          {isAddOnEligibleCartItem(item) && (
                            <div className="border-t border-[#f0dfcf] bg-[#fffaf5] px-3 py-3">
                              <p className="mb-2 text-xs font-bold text-[#1B324D]">
                                Add a curry mix
                              </p>
                              {!selectedSubHub?.id && (
                                <p className="text-xs text-[#80634e]" role="status">
                                  Choose a delivery location to see available add-ons.
                                </p>
                              )}
                              {selectedSubHub?.id && !isHubReady && (
                                <p className="text-xs text-[#80634e]" role="status">
                                  Preparing available add-ons…
                                </p>
                              )}
                              {addOnProductsQuery.isLoading && (
                                <p className="text-xs text-[#80634e]" role="status">
                                  Loading add-ons…
                                </p>
                              )}
                              {addOnProductsQuery.isError && (
                                <p className="text-xs text-[#80634e]" role="status">
                                  Add-ons are temporarily unavailable.
                                </p>
                              )}
                              {addOnProductsQuery.isSuccess &&
                                !addOnProductsQuery.isError &&
                                addOnProducts.filter((product) => isAddOnCompatible(product, item)).length === 0 && (
                                  <p className="text-xs text-[#80634e]">
                                    No add-ons are available for this item.
                                  </p>
                                )}
                              <div className="space-y-2">
                                {addOnProducts
                                  .filter((product) => isAddOnCompatible(product, item))
                                  .map((product) => {
                                    const selection = item.addOns?.find(
                                      (addOn) => addOn.addOnProductId === String(product.id),
                                    );
                                    const snapshot = toCartAddOn(product);
                                    return (
                                      <div
                                        key={`${item.id}:${product.id}`}
                                        className="flex items-center justify-between gap-3 rounded-xl border border-[#ead9c8] bg-white px-3 py-2"
                                        data-testid={`cart-addon-${item.id}-${product.id}`}
                                      >
                                        <div className="min-w-0">
                                          <p className="truncate text-xs font-semibold text-[#542813]">
                                            {product.name}
                                            {product.weight ? ` · ${product.weight}` : ""}
                                          </p>
                                          {product.description && (
                                            <p className="mt-0.5 line-clamp-2 text-[11px] text-[#80634e]">
                                              {product.description}
                                            </p>
                                          )}
                                          <p className="mt-1 text-xs font-bold text-[#a84d12]">
                                            ₹{formatStorePrice(product.price)}
                                          </p>
                                        </div>
                                        {selection ? (
                                          <div className="flex shrink-0 items-center gap-1 rounded-full border border-[#e6c7a9] bg-[#fff8f0] px-1">
                                            <button
                                              type="button"
                                              aria-label={`Remove one ${product.name}`}
                                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#7b3a14] hover:bg-white"
                                              onClick={() => updateAddOnQuantity(item.id, snapshot, selection.quantity - 1)}
                                            >
                                              <Minus className="h-3 w-3" />
                                            </button>
                                            <span className="w-4 text-center text-xs font-bold text-[#542813]">
                                              {selection.quantity}
                                            </span>
                                            <button
                                              type="button"
                                              aria-label={`Add one ${product.name}`}
                                              disabled={selection.quantity >= 99}
                                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#7b3a14] hover:bg-white disabled:opacity-40"
                                              onClick={() => updateAddOnQuantity(item.id, snapshot, selection.quantity + 1)}
                                            >
                                              <Plus className="h-3 w-3" />
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            className="shrink-0 rounded-full border border-[#1B324D] px-3 py-1.5 text-xs font-semibold text-[#1B324D] hover:bg-[#1B324D] hover:text-white"
                                            onClick={() => updateAddOnQuantity(item.id, snapshot, 1)}
                                            data-testid={`button-add-addon-${item.id}-${product.id}`}
                                          >
                                            Add
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}
                                {(addOnProductsQuery.isSuccess || addOnProductsQuery.isError) &&
                                  (item.addOns ?? [])
                                    .filter((selected) =>
                                      !addOnProducts.some((product) =>
                                        String(product.id) === selected.addOnProductId &&
                                        isAddOnCompatible(product, item),
                                      ),
                                    )
                                    .map((selected) => {
                                      const { quantity: _quantity, ...snapshot } = selected;
                                      return (
                                        <div
                                          key={`${item.id}:unavailable:${selected.addOnProductId}`}
                                          className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2"
                                        >
                                          <p className="min-w-0 truncate text-xs text-[#80634e]">
                                            {selected.name} is unavailable for this item.
                                          </p>
                                          <button
                                            type="button"
                                            className="shrink-0 text-xs font-semibold text-[#1B324D] underline"
                                            onClick={() => updateAddOnQuantity(item.id, snapshot, 0)}
                                          >
                                            Remove
                                          </button>
                                        </div>
                                      );
                                    })}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Coupon Section — collapsible */}
                    {cartCoupons.length > 0 && (
                      <div className="mx-4 mt-4 border border-[#e6c7a9] bg-white rounded-2xl overflow-hidden shadow-[0_3px_10px_rgba(82,39,15,.05)]">
                        {/* Header — always visible, tap to expand/collapse */}
                        <button
                          type="button"
                          onClick={() => setCouponExpanded(s => !s)}
                          className="w-full flex items-center gap-2.5 px-4 py-3 bg-[#fff5e9] hover:bg-[#ffedd9] transition-colors"
                          aria-expanded={couponExpanded}
                          data-testid="button-toggle-coupons"
                        >
                          <span
                            aria-hidden
                            className="w-5 h-5 shrink-0 inline-block"
                            style={{
                              backgroundColor: "#7B3A14",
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
                            {appliedCoupon ? (
                              <span className="text-sm font-semibold text-emerald-700 flex items-center gap-1.5">
                                <span className="font-mono tracking-wider">{appliedCoupon.code}</span>
                                <span className="font-normal text-emerald-600">· saved ₹{discountAmount}</span>
                              </span>
                            ) : (
                                <span className="text-sm font-bold text-[#542813]">
                                Offers Available
                              </span>
                            )}
                          </div>
                          {couponExpanded
                            ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
                            : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
                        </button>

                        {/* Expanded body */}
                        {couponExpanded && (
                          <>
                            {/* Applied coupon banner */}
                            {appliedCoupon && (
                              <div className="flex items-center justify-between px-4 py-3 bg-[#7b3a14] border-t border-[#5c2a0e]">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    aria-hidden
                                    className="w-5 h-5 shrink-0 inline-block"
                                    style={{
                                      backgroundColor: "#ffffff",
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
                                  <div className="min-w-0">
                                    <span className="font-mono font-bold text-sm text-white tracking-wider">{appliedCoupon.code}</span>
                                    <p className="text-xs text-white/90">
                                      {appliedCoupon.type === "flat" ? `₹${discountAmount} off applied!` : `${appliedCoupon.discountValue}% off — you save ₹${discountAmount}!`}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  onClick={() => { setAppliedCoupon(null); setCouponError(""); }}
                                  className="w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center shrink-0 transition-colors ml-3"
                                  aria-label="Remove coupon"
                                  data-testid="button-remove-coupon"
                                >
                                  <img src={iconBinImg} alt="" className="w-3.5 h-3.5 object-contain" style={{ filter: "brightness(0) invert(1)" }} />
                                </button>
                              </div>
                            )}

                            {/* Manual code entry */}
                            {!appliedCoupon && (
                              <div className="px-4 py-3 border-t border-[#f0dfcf]">
                                <div className="flex gap-2 w-full min-w-0">
                                  <input
                                    type="text"
                                    value={couponInput}
                                    onChange={e => { setCouponInput(e.target.value.toUpperCase()); setCouponError(""); }}
                                    onKeyDown={e => e.key === "Enter" && applyFromInput()}
                                    placeholder="Enter coupon code"
                                    className="flex-1 min-w-0 h-9 px-4 text-sm font-mono font-semibold tracking-wider rounded-full border border-[#e6c7a9] bg-[#fffdfb] focus:outline-none focus:border-[#c8651b] placeholder:font-normal placeholder:tracking-normal"
                                    data-testid="input-coupon-code"
                                  />
                                  <button
                                    onClick={applyFromInput}
                                    disabled={!couponInput.trim() || isApplyingCoupon}
                                    className="shrink-0 whitespace-nowrap px-4 h-9 rounded-full text-white text-xs font-bold disabled:opacity-40 transition-colors flex items-center gap-1.5"
                                    style={{ backgroundColor: "#C8651B" }}
                                    data-testid="button-apply-coupon"
                                  >
                                    {isApplyingCoupon ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                                    Apply
                                  </button>
                                </div>
                                {couponError && (
                                  <p className="text-xs text-red-500 mt-1.5 flex items-center gap-1">
                                    <AlertCircle className="w-3 h-3 shrink-0" /> {couponError}
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Coupon list */}
                            <div className="divide-y divide-[#f0dfcf] border-t border-[#f0dfcf]">
                              {(showAllCoupons ? visibleCartCoupons : visibleCartCoupons.slice(0, 3)).map(coupon => {
                                const exhausted = isCouponExhausted(coupon);
                                const applicable = isCouponApplicable(coupon);
                                const isApplied = appliedCoupon?.id === coupon.id;
                                const belowMin = !exhausted && coupon.minOrderAmount > totalPrice;
                                const needed = belowMin ? coupon.minOrderAmount - totalPrice : 0;
                                const usageInfo = customer ? userCouponUsage[coupon.code] : undefined;
                                const remaining = usageInfo && usageInfo.limit > 0
                                  ? usageInfo.limit - usageInfo.usedCount
                                  : null;
                                return (
                                  <div
                                    key={coupon.id}
                                    className={`flex items-center justify-between px-4 py-3 transition-colors ${applicable ? "bg-white hover:bg-[#fffaf5]" : "bg-[#fbf1e6] opacity-60"}`}
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                      <span
                                        aria-hidden
                                        className="w-6 h-6 shrink-0 inline-block mt-0.5"
                                        style={{
                                          backgroundColor: applicable ? "#7B3A14" : "#9CA3AF",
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
                                          className={`font-mono font-bold text-xs tracking-wider rounded-full px-2.5 py-0.5 text-white inline-block ${applicable ? "" : "opacity-60"}`}
                                          style={{ backgroundColor: "#C8651B" }}
                                        >
                                          {coupon.code}
                                        </span>
                                        <p className="text-xs text-muted-foreground mt-1 whitespace-normal break-words leading-snug">{coupon.description}</p>
                                        {exhausted && (
                                          <p className="text-[10px] text-red-500 mt-0.5 font-medium">Limit reached</p>
                                        )}
                                        {belowMin && coupon.minOrderAmount > 0 && (
                                          <p className="text-[10px] text-amber-600 mt-0.5 font-medium">Add ₹{needed} more to unlock</p>
                                        )}
                                      </div>
                                    </div>
                                    {(() => {
                                      const isThisApplying = applyingCouponId === coupon.id;
                                      return (
                                        <button
                                          onClick={() => { if (applicable && !isApplied && !isApplyingCoupon) { applyCartCoupon(coupon); } }}
                                          disabled={!applicable || isApplied || isApplyingCoupon || exhausted}
                                          className={`ml-3 shrink-0 text-xs font-bold px-3.5 py-1.5 rounded-full transition-colors flex items-center gap-1 ${
                                            isApplied
                                              ? "text-white cursor-default"
                                              : exhausted
                                                ? "bg-red-50 text-red-400 cursor-not-allowed"
                                                : applicable
                                                  ? "text-white"
                                                  : "bg-muted text-muted-foreground cursor-not-allowed"
                                          }`}
                                          style={
                                            isApplied
                                               ? { backgroundColor: "#356b4a" }
                                              : applicable && !exhausted
                                                 ? { backgroundColor: "#7B3A14" }
                                                : undefined
                                          }
                                        >
                                          {isThisApplying ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                                          {isApplied ? "Applied" : exhausted ? "Limit reached" : applicable ? "Apply" : "Locked"}
                                        </button>
                                      );
                                    })()}
                                  </div>
                                );
                              })}
                              {visibleCartCoupons.length > 3 && (
                                <button
                                  onClick={() => setShowAllCoupons(s => !s)}
                                  className="w-full py-2.5 text-xs text-[#a84d12] font-semibold flex items-center justify-center gap-1 hover:bg-[#fff5e9]"
                                >
                                  {showAllCoupons ? <><ChevronUp className="w-3 h-3" /> Show less</> : <><ChevronDown className="w-3 h-3" /> +{visibleCartCoupons.length - 3} more coupons</>}
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}

{/* Fresh Stock Xchange Wallet — shown right below Offers */}
                    {customer && walletBalance > 0 && (
                      <div className="mx-4 mt-4">
                        <button
                          type="button"
                          onClick={() => setUseWallet(w => !w)}
                          className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border-2 transition-all text-left ${useWallet ? "border-[#7B3A14] bg-[#7B3A14]/5" : "border-[#e6c7a9] bg-white hover:border-[#c8651b]/50"}`}
                          data-testid="button-toggle-wallet"
                        >
                          <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${useWallet ? "border-[#7B3A14]" : "border-[#d3bba7]"}`}>
                            {useWallet && <div className="w-2 h-2 rounded-full bg-[#7B3A14]" />}
                          </div>
                          <img
                            src={iconWalletImg}
                            alt=""
                            className="w-5 h-5 object-contain shrink-0"
                            style={{ filter: "brightness(0) saturate(100%) invert(28%) sepia(48%) saturate(1517%) hue-rotate(212deg) brightness(91%) contrast(89%)" }}
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground">Use Fresh Stock Xchange Wallet</p>
                            <p className="text-xs text-muted-foreground">
                              Balance: <span className="font-bold" style={{ color: "#7B3A14" }}>₹{walletBalance.toLocaleString("en-IN")}</span>
                              {useWallet && walletDeduction > 0 && (
                                <span className="ml-1 font-semibold" style={{ color: "#7B3A14" }}> · −₹{walletDeduction} applied</span>
                              )}
                            </p>
                          </div>
                        </button>
                      </div>
                    )}

                    </div>
                    <aside className="cart-checkout-column">
                    {/* Shipping Address */}
                    <div className="px-4 mt-5 mb-2">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-semibold text-foreground text-sm flex items-center gap-1.5">
                          <span
                            aria-hidden
                            className="w-4 h-4 inline-block"
                            style={{
                              backgroundColor: "#7B3A14",
                              WebkitMaskImage: `url(${iconShippingHomeImg})`,
                              maskImage: `url(${iconShippingHomeImg})`,
                              WebkitMaskRepeat: "no-repeat",
                              maskRepeat: "no-repeat",
                              WebkitMaskSize: "contain",
                              maskSize: "contain",
                              WebkitMaskPosition: "center",
                              maskPosition: "center",
                            }}
                          />
                          Shipping Address
                        </h3>
                        {(customer || isGuestCheckout) && !showAddForm ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              if (customer) openAddForm();
                              else if (guestAddress) openEditAddressForm(guestAddress);
                              else openAddForm();
                            }}
                            className="rounded-full h-8 px-3 text-xs text-white gap-1 hover:opacity-90"
                            style={{ backgroundColor: "#C8651B" }}
                            data-testid="button-add-address"
                          >
                            <Plus className="w-3 h-3" />
                            {customer ? "Add Address" : guestAddress ? "Edit Details" : "Add Delivery Details"}
                          </Button>
                        ) : null}
                      </div>

                      {!showAddForm && savedAddresses.length > 0 &&
                        (isCityAreasLoading || cityAreasError || cityAreas.length === 0 || !selectedCityArea) && (
                          <div className="mb-4 rounded-xl border border-orange-200 bg-orange-50/60 p-3">
                            {isCityAreasLoading ? (
                              <p className="text-xs text-muted-foreground">Checking the saved Area/City…</p>
                            ) : cityAreasError ? (
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs text-red-700">{cityAreasError}</p>
                                <Button type="button" size="sm" variant="outline" onClick={reloadCityAreas}>Retry</Button>
                              </div>
                            ) : cityAreas.length === 0 ? (
                              <p className="text-xs text-red-700">No active areas are configured for this hub.</p>
                            ) : (
                              <p className="text-xs text-red-700">
                                This saved address has no active Area/City. Edit it here or add a new address.
                              </p>
                            )}
                          </div>
                        )}

                      {/* Inline Add Address form */}
                      {(customer || isGuestCheckout) && showAddForm && (
                        <div className="space-y-3 mb-4 pb-4 border-b border-[#ead9c8]">
                          <div className="flex items-center justify-between mb-1">
                            <p className="text-sm font-medium text-foreground">
                              {isGuestCheckout
                                ? editingAddress ? "Edit delivery details" : "Delivery details"
                                : editingAddress ? "Edit Address" : "New Address"}
                            </p>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={closeAddressForm}
                              className="w-7 h-7 rounded-full text-muted-foreground"
                              data-testid="button-close-address-form"
                            >
                              <X className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                          <CustomerAddressFields
                            form={addForm}
                            onChange={setAddForm}
                            cityAreas={cityAreas}
                            isCityAreasLoading={isCityAreasLoading}
                            cityAreasError={cityAreasError}
                            onRetryCityAreas={reloadCityAreas}
                            areaSelectId="checkout-address-city-area"
                          />
                          <div className="flex gap-2 pt-3">
                            <Button
                              onClick={closeAddressForm}
                              className="flex-1 rounded-xl text-white font-medium hover:opacity-90"
                              style={{ backgroundColor: "#9b603b" }}
                              data-testid="button-cancel-address"
                            >
                              Cancel
                            </Button>
                            <Button
                              onClick={saveAddress}
                              disabled={isSavingAddress}
                              className="flex-1 rounded-xl text-white font-medium hover:opacity-90"
                              style={{ backgroundColor: "#C8651B" }}
                              data-testid="button-save-address"
                            >
                              {isSavingAddress
                                ? <><Loader2 className="w-4 h-4 animate-spin mr-2 inline" />Saving...</>
                                : isGuestCheckout ? "Use for this order" : editingAddress ? "Update Address" : "Save Address"}
                            </Button>
                          </div>
                        </div>
                      )}

                      {!customer && !isGuestCheckout ? (
                        <button
                          onClick={() => { setIsCartOpen(false); navigate("/"); }}
                          className="w-full border-2 border-dashed border-[#e6c7a9] rounded-2xl bg-white p-4 text-center text-[#80634e] hover:border-[#c8651b] hover:text-[#7b3a14] transition-colors"
                        >
                          <MapPin className="w-6 h-6 mx-auto mb-1 opacity-40" />
                          <p className="text-sm font-medium">Please log in to use saved addresses</p>
                          <p className="text-xs mt-1 opacity-70">Tap to sign in with your phone</p>
                        </button>
                      ) : savedAddresses.length === 0 && !showAddForm ? (
                        <button onClick={openAddForm} className="w-full border-2 border-dashed border-[#e6c7a9] rounded-2xl bg-white p-4 flex flex-col items-center text-center text-[#80634e] hover:border-[#c8651b] hover:text-[#7b3a14] transition-colors" data-testid="button-add-first-address">
                          <Lottie animationData={emptyAddressAnim} loop className="w-16 h-16" />
                          <p className="text-sm font-medium">+ Add delivery details</p>
                        </button>
                      ) : savedAddresses.length > 0 ? (
                        <div className="space-y-2">
                          {savedAddresses.map((addr, addrIdx) => (
                            <button
                              key={addr.id || addr.pincode || addrIdx}
                              type="button"
                              onClick={() => handleSavedAddressSelect(addr)}
                              className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all ${activeAddressId === addr.id ? "border-[#c8651b] bg-[#fff7ed]" : "border-[#e6c7a9] bg-white hover:border-[#c8651b]/50"}`}
                              data-testid={`address-option-${addr.id}`}
                            >
                              <div className="flex items-start gap-2.5">
                                <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${activeAddressId === addr.id ? "border-[#c8651b]" : "border-[#d3bba7]"}`}>
                                  {activeAddressId === addr.id && <div className="w-2 h-2 rounded-full bg-[#c8651b]" />}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-0.5">
                                    <span className="font-semibold text-sm text-foreground">{addr.name || customer?.name}</span>
                                    <span className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-full ${addressTypeColors[addr.type] || "bg-slate-100 text-slate-500"}`}>
                                      {addr.label}
                                    </span>
                                  </div>
                                  <p className="text-xs text-[#80634e]">{addr.phone || customer?.phone}</p>
                                  <p className="text-xs text-[#80634e] mt-0.5 leading-relaxed">
                                    {[addr.building, addr.street, addr.area, addr.pincode].filter(Boolean).join(", ")}
                                  </p>
                                  {addr.cityArea && (
                                    <p className="mt-1 text-[11px] font-semibold text-[#a84d12]">
                                      Area/City: {addr.cityArea}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {!showAddForm && activeSavedAddress && (customer || isGuestCheckout) && (
                        <div className="mt-2 flex justify-start lg:justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openEditAddressForm(activeSavedAddress)}
                            className="h-9 rounded-full border-[#d9c1ac] px-3 text-sm text-[#7b3a14] hover:bg-[#fff7ed]"
                            data-testid="button-edit-selected-address"
                          >
                            <Pencil className="mr-1.5 h-3.5 w-3.5" />
                            Edit selected address
                          </Button>
                        </div>
                      )}
                    </div>

                    <section
                      className="mx-4 mt-4 rounded-2xl border border-[#e6c7a9] bg-white p-4 shadow-[0_3px_10px_rgba(82,39,15,.05)]"
                      aria-labelledby="cart-order-note-heading"
                    >
                      <div className="flex items-start gap-2.5">
                        <img
                          src={notesIconImg}
                          alt=""
                          aria-hidden="true"
                          className="mt-0.5 h-5 w-5 shrink-0 object-contain"
                        />
                        <div className="min-w-0 flex-1">
                          <Label
                            id="cart-order-note-heading"
                            htmlFor="cart-order-note"
                            className="text-sm font-bold text-[#542813]"
                          >
                            Add a note for the store <span className="font-normal text-[#80634e]">(optional)</span>
                          </Label>
                          <p className="mt-1 text-xs text-[#80634e]">
                            Share a special request by text or voice.
                          </p>
                        </div>
                      </div>
                      <Textarea
                        id="cart-order-note"
                        value={orderNote}
                        onChange={(event) => setOrderNote(event.target.value)}
                        maxLength={ORDER_NOTE_MAX_LENGTH}
                        rows={3}
                        placeholder="For example: Please pack the items separately."
                        aria-describedby="cart-order-note-count"
                        className="mt-3 min-h-20 resize-y rounded-xl border-[#e6c7a9] bg-[#fffaf5] text-sm text-[#542813] placeholder:text-[#a58a76] focus-visible:ring-[#c8651b]"
                        data-testid="textarea-order-note"
                      />
                      <p id="cart-order-note-count" className="mt-1 text-right text-[11px] text-[#80634e]">
                        {orderNote.length}/{ORDER_NOTE_MAX_LENGTH}
                      </p>
                      <OrderVoiceNoteRecorder
                        onVoiceNoteIdChange={setOrderVoiceNoteId}
                        onBusyChange={setIsVoiceNoteBusy}
                      />
                    </section>

                    {/* Bill Details */}
                    <div className="mx-4 mt-4 border border-[#e6c7a9] bg-white rounded-2xl p-4 space-y-2.5 shadow-[0_3px_10px_rgba(82,39,15,.05)]">
                      <h3 className="font-bold text-[#542813] text-sm mb-3">Bill Details</h3>
                      {items.map(item => (
                        <div key={item.id} className="space-y-1.5">
                          <div className="flex justify-between text-sm">
                            <span className="text-[#80634e] min-w-0 truncate mr-2">
                              {item.name} × {item.quantity}
                              {(item.pieces || item.serves) && (
                                <span className="block truncate text-[11px] text-[#80634e]">
                                  {item.pieces && `Pieces: ${formatProductMetadataValue(item.pieces, "Pieces")}`}
                                  {item.pieces && item.serves ? " · " : ""}
                                  {item.serves && `Serves: ${formatProductMetadataValue(item.serves, "Serves")}`}
                                </span>
                              )}
                              {item.cuttingMethods?.length ? (
                                <span className="block truncate text-[11px] text-[#7B3A14]">
                                  Cutting: {item.cuttingMethods.join(", ")}
                                </span>
                              ) : null}
                              {item.offerIsFree && (
                                <span className="block truncate text-[11px] font-semibold text-emerald-700">
                                  Free from {item.offerName ?? "bulk offer"}{item.offerCuttingOption?.price ? ` · cutting +₹${formatStorePrice(item.offerCuttingOption.price)}` : ""}
                                </span>
                              )}
                            </span>
                            <span className="font-medium flex-shrink-0">
                              ₹{formatStorePrice(Number(item.price ?? 0) * item.quantity)}
                            </span>
                          </div>
                          {(item.addOns ?? []).map((addOn) => (
                            <div
                              key={`${item.id}:${addOn.addOnProductId}`}
                              className="flex justify-between gap-2 pl-3 text-xs text-[#80634e]"
                              data-testid={`bill-addon-${item.id}-${addOn.addOnProductId}`}
                            >
                              <span className="min-w-0 truncate">
                                Add-on: {addOn.name} × {addOn.quantity}
                              </span>
                              <span className="shrink-0 font-medium">
                                ₹{formatStorePrice(addOn.price * addOn.quantity)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                      <div className="pt-2 border-t border-[#ead9c8] space-y-2">
                        <div className="flex justify-between text-sm">
                          <span className="text-[#80634e]">Subtotal</span>
                          <span className="font-medium">₹{totalPrice}</span>
                        </div>
                        {discountAmount > 0 && (
                          <div className="flex justify-between text-sm">
                            <span className="text-emerald-600 flex items-center gap-1">
                              <Tag className="w-3 h-3" /> Coupon ({appliedCoupon!.code})
                            </span>
                            <span className="font-semibold text-emerald-600">−₹{discountAmount}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-sm">
                          <span className="text-[#80634e]">Delivery fee</span>
                          <span className={areaDeliveryCharge > 0 ? "font-semibold" : "font-semibold text-emerald-600"}>
                            {areaDeliveryCharge > 0 ? `₹${areaDeliveryCharge}` : "FREE"}
                          </span>
                        </div>
                        {walletDeduction > 0 && (
                          <div className="flex justify-between text-sm">
                            <span className="text-[#7B3A14] flex items-center gap-1">
                              <img src={iconWalletImg} alt="" className="w-3 h-3 object-contain" style={{ filter: "brightness(0) saturate(100%) invert(23%) sepia(36%) saturate(1020%) hue-rotate(344deg) brightness(94%) contrast(93%)" }} />
                              Wallet
                            </span>
                            <span className="font-semibold text-[#7B3A14]">−₹{walletDeduction}</span>
                          </div>
                        )}
                      </div>
                      <div className="pt-2 border-t border-[#ead9c8] flex justify-between items-center">
                        <span className="font-bold text-foreground">Total</span>
                        <div className="text-right">
                          {(discountAmount > 0 || walletDeduction > 0) && (
                            <p className="text-xs text-muted-foreground line-through">
                              ₹{rawTotal}
                            </p>
                          )}
                          <span className="text-lg font-bold text-[#a84d12]">₹{finalTotal}</span>
                        </div>
                      </div>
                    </div>

                    {isPreorderCart && (
                      <div className="px-4 mt-5 mb-2">
                        <h3 className="font-semibold text-foreground text-sm mb-3">Preorder delivery date</h3>
                        {!firstValidPreorderDate && (
                          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 mb-2 text-xs text-amber-800" role="alert">
                            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                            <span>No common preorder date is available for these items.</span>
                          </div>
                        )}
                        {firstValidPreorderDate && !isPreorderDateSelectable(selectedDeliveryDate) && (
                          <div className="mb-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900" role="alert">
                            Your selected date is no longer available for every preorder item. Choose another date to continue.
                          </div>
                        )}
                        <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                          <PopoverTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              className="w-full justify-between rounded-xl border-2 border-[#e6c7a9] bg-white font-semibold text-sm"
                              data-testid="preorder-delivery-date"
                            >
                              <span>{format(selectedDeliveryDate, "dd-MM-yyyy")}</span>
                              <span className="text-xs text-muted-foreground">
                                {format(selectedDeliveryDate, "EEE, dd MMM")}
                              </span>
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent align="start" className="w-auto p-0">
                            <Calendar
                              mode="single"
                              selected={selectedDeliveryDate}
                              onSelect={(date) => {
                                if (!date || !isPreorderDateSelectable(date)) return;
                                date.setHours(0, 0, 0, 0);
                                setSelectedDeliveryDate(date);
                                updatePreorderDeliveryDate(getDateKey(date));
                                setDatePickerOpen(false);
                              }}
                              disabled={(date) => !isPreorderDateSelectable(date)}
                              initialFocus
                            />
                          </PopoverContent>
                        </Popover>
                      </div>
                    )}
                    {!isPreorderCart && (
                      <div
                        className="mx-4 mt-4 rounded-xl border border-[#e6c7a9] bg-[#fffaf5] p-3.5 text-[#542813]"
                        data-testid="delivery-schedule-choice"
                      >
                        <div className="mb-2.5 flex items-center gap-2">
                          <CalendarDays className="h-4 w-4 shrink-0 text-[#a84d12]" aria-hidden="true" />
                          <div>
                            <p className="text-sm font-bold">Delivery schedule</p>
                            <p className="text-xs text-[#80634e]">
                              {isAfterDeliveryCutoff
                                ? "Orders placed after 5:00 PM are delivered tomorrow."
                                : "Choose when you’d like your order delivered."}
                            </p>
                          </div>
                        </div>
                        <div
                          className="grid grid-cols-2 gap-2"
                          role="radiogroup"
                          aria-label="Choose delivery date"
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={!isNextDayDelivery}
                            disabled={isAfterDeliveryCutoff}
                            onClick={() => setNextDayDeliverySelected(false)}
                            className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                              !isNextDayDelivery
                                ? "border-[#a84d12] bg-[#fff0df] ring-1 ring-[#a84d12]"
                                : "border-[#e6c7a9] bg-white"
                            } ${isAfterDeliveryCutoff ? "cursor-not-allowed opacity-45" : "hover:border-[#c8651b]"}`}
                            data-testid="delivery-option-today"
                          >
                            <span className="block text-sm font-bold">Today</span>
                            <span className="block text-xs text-[#80634e]">
                              {formatIndiaDateLabel(todayDeliveryDate)}
                            </span>
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={isNextDayDelivery}
                            onClick={() => setNextDayDeliverySelected(true)}
                            className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                              isNextDayDelivery
                                ? "border-[#a84d12] bg-[#fff0df] ring-1 ring-[#a84d12]"
                                : "border-[#e6c7a9] bg-white"
                            } hover:border-[#c8651b]`}
                            data-testid="delivery-option-tomorrow"
                          >
                            <span className="block text-sm font-bold">Next day</span>
                            <span className="block text-xs text-[#80634e]">
                              {formatIndiaDateLabel(tomorrowDeliveryDate)}
                            </span>
                          </button>
                        </div>
                        <p className="mt-2 text-xs font-semibold text-[#704526]" role="status">
                          Expected delivery: {formatIndiaDateLabel(currentDeliverySchedule.deliveryDate)}
                        </p>
                      </div>
                    )}

                    {/* Payment Method — hidden when wallet covers the full total */}
                    {finalTotal > 0 && (
                    <div className="px-4 mt-5 mb-4 space-y-3">
                      <h3 className="font-bold text-[#542813] text-sm flex items-center gap-1.5">
                        <span
                          aria-hidden
                          className="w-4 h-4 inline-block"
                          style={{
                            backgroundColor: "#7B3A14",
                            WebkitMaskImage: `url(${iconWalletImg})`,
                            maskImage: `url(${iconWalletImg})`,
                            WebkitMaskRepeat: "no-repeat",
                            maskRepeat: "no-repeat",
                            WebkitMaskSize: "contain",
                            maskSize: "contain",
                            WebkitMaskPosition: "center",
                            maskPosition: "center",
                          }}
                        />
                        Payment Method
                      </h3>
                      <div
                        aria-label="UPI"
                        aria-disabled={!phonePeEnabled}
                        className={`w-full flex items-center gap-2.5 p-3 rounded-xl border-2 ${
                          phonePeEnabled
                            ? "border-[#c8651b] bg-[#fff7ed]"
                            : "border-[#e6c7a9] bg-white opacity-60"
                        }`}
                        data-testid="payment-upi"
                      >
                        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                          phonePeEnabled ? "border-[#c8651b]" : "border-[#d3bba7]"
                        }`}>
                          {phonePeEnabled && <div className="w-2 h-2 rounded-full bg-[#c8651b]" />}
                        </div>
                        <span className="text-sm font-medium text-foreground">UPI</span>
                      </div>
                      {!phonePeEnabled && (
                        <p className="text-xs text-muted-foreground">
                          UPI is unavailable until live payment credentials are configured on this server.
                        </p>
                      )}
                    </div>
                    )}
                    </aside>
                    </div>
                  </div>

                  <div className="cart-sticky-footer bg-white px-4 py-3 border-t border-slate-200 sticky bottom-0 z-10">
                    <div className="mx-auto flex max-w-7xl items-center justify-end gap-5">
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">Total</p>
                        {(discountAmount > 0 || walletDeduction > 0) && (
                          <p className="text-xs text-muted-foreground line-through">₹{rawTotal}</p>
                        )}
                        <p className="text-xl font-extrabold text-foreground">₹{finalTotal}</p>
                        {discountAmount > 0 && (
                          <p className="text-[10px] text-emerald-700 font-semibold">Saved ₹{discountAmount} with {appliedCoupon!.code}</p>
                        )}
                        {walletDeduction > 0 && (
                          <p className="text-[10px] font-semibold text-emerald-700">−₹{walletDeduction} from Wallet</p>
                        )}
                      </div>
                      <Button
                        onClick={placeOrder}
                        disabled={
                          isPending ||
                          isProcessingPayment ||
                          isVoiceNoteBusy ||
                          savedAddresses.length === 0 ||
                          !isHubReady ||
                          !selectedCityArea ||
                          isCityAreasLoading ||
                          Boolean(cityAreasError) ||
                          (paymentMethod === "online" && finalTotal > 0 && !phonePeEnabled)
                        }
                        className="h-12 px-8 !rounded-full font-bold bg-primary text-white hover:brightness-105 shadow-sm flex items-center gap-2"
                        data-testid="button-place-order"
                      >
                        {!isHubReady
                          ? <><Loader2 className="w-4 h-4 animate-spin" />Loading delivery details...</>
                          : isVoiceNoteBusy
                            ? "Finish voice note first"
                          : isPending || isProcessingPayment
                         ? <><Loader2 className="w-4 h-4 animate-spin" />{paymentMethod === "online" && isProcessingPayment && finalTotal > 0 ? "Opening payment..." : "Placing..."}</>
                          : <>{paymentMethod === "online" && finalTotal > 0 ? "Pay Now" : "Place Order"} <ChevronRight className="w-4 h-4" /></>
                        }
                      </Button>
                    </div>
                    {!customer && !TEMPORARY_GUEST_CHECKOUT_ENABLED && (
                      <p className="text-xs text-center text-muted-foreground mt-2">Please log in to place an order</p>
                    )}
                    {customer && savedAddresses.length === 0 && (
                      <p className="text-xs text-center text-muted-foreground mt-2">Please add a delivery address to proceed</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={isStockIssueDialogOpen} onOpenChange={setIsStockIssueDialogOpen}>
        <DialogContent
          className="max-w-md rounded-3xl border border-rose-100 p-0 shadow-2xl"
          data-testid="dialog-stock-unavailable"
        >
          <div className="p-6 sm:p-7">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <DialogHeader className="space-y-2 text-left">
              <DialogTitle className="text-xl font-bold text-slate-900">
                {stockIssueRows.some((row) => row.warning.startsWith("Item went out of stock"))
                  ? "Items went out of stock"
                  : "Not enough stock for your cart"}
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed text-slate-600">
                The listed items are out of stock or don’t have enough quantity for your cart. Replace them, reduce the quantity, or remove them before paying.
              </DialogDescription>
            </DialogHeader>

            <div className="mt-5 max-h-64 space-y-2 overflow-y-auto pr-1" role="list">
              {stockIssueRows.length > 0 ? stockIssueRows.map((row) => (
                <div
                  key={row.cartItemId}
                  className="rounded-2xl border border-rose-100 bg-rose-50/60 p-3"
                  role="listitem"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{row.name}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{row.details}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-600">
                      Qty {row.quantity}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-rose-700">{row.warning}</p>
                </div>
              )) : (
                <div className="rounded-2xl border border-rose-100 bg-rose-50/60 p-3 text-sm text-slate-700">
                  One or more items are no longer available in the requested quantity.
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
              <Button
                variant="outline"
                onClick={findStockIssueReplacements}
                className="h-11 flex-1 rounded-xl border-slate-200 font-semibold text-slate-700"
                data-testid="button-find-replacements"
              >
                Find replacements
              </Button>
              <Button
                variant="destructive"
                onClick={removeStockIssueItems}
                disabled={stockIssueRows.length === 0}
                className="h-11 flex-1 rounded-xl font-semibold"
                data-testid="button-remove-unavailable-items"
              >
                Remove from current cart
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Address Dialog (deprecated - now inline in drawer) */}
      <Dialog open={false} onOpenChange={setShowAddForm}>
        <DialogContent className="max-w-2xl w-full rounded-2xl p-0 gap-0 flex flex-col max-h-[92vh]">
          <DialogHeader className="px-6 py-5 border-b border-border/30 shrink-0">
            <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
              <MapPin className="w-5 h-5 text-primary" /> Add Delivery Address
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5">

            {/* Location Search + Current Location */}
            <div className="space-y-3">
              {/* Search input */}
              <div className="relative">
                {locSearching ? (
                  <Loader2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-primary animate-spin pointer-events-none" />
                ) : (
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                )}
                <input
                  ref={locInputRef}
                  type="text"
                  value={locSearch}
                  onChange={e => { setLocSearch(e.target.value); setGeoFillStatus("idle"); setGeoFillMessage(""); }}
                  onFocus={() => locSearch.trim().length >= 2 && setShowLocDropdown(true)}
                  placeholder="Search area, locality, landmark or pincode..."
                  className="w-full h-12 pl-10 pr-10 rounded-2xl border-2 border-border/60 focus:border-primary/60 bg-slate-50 focus:bg-white text-sm font-medium placeholder:text-muted-foreground/60 outline-none transition-all"
                  data-testid="input-location-search-address"
                />
                {locSearch && (
                  <button
                    onClick={() => { setLocSearch(""); setLocResults([]); setShowLocDropdown(false); }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-muted-foreground/20 flex items-center justify-center hover:bg-muted-foreground/30 transition-colors"
                  >
                    <X className="w-3 h-3 text-muted-foreground" />
                  </button>
                )}

                {/* Search Dropdown */}
                {showLocDropdown && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-2xl border border-border/50 shadow-2xl z-20 overflow-hidden">
                    {/* Use current location — always at top of dropdown */}
                    <button
                      onClick={() => { setShowLocDropdown(false); setLocSearch(""); handleAutoFillLocation(); }}
                      disabled={geoFilling}
                      className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-primary/5 transition-colors border-b border-border/30"
                    >
                      <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                        <Navigation className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-primary">Use current location</p>
                        <p className="text-xs text-muted-foreground">Auto-detect & fill area & pincode</p>
                      </div>
                    </button>

                    {mapsLoadError ? (
                      <div className="px-4 py-3 text-sm text-destructive">{mapsErrorMessage}</div>
                    ) : locSearching ? (
                      <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{mapsReady ? "Finding locations..." : "Loading Google Maps..."}</span>
                      </div>
                    ) : locSearchFailed ? (
                      <div className="px-4 py-3 text-sm text-destructive">
                        Google Places search is unavailable. Check that Places API (New) is enabled for this key.
                      </div>
                    ) : locResults.length === 0 && locSearch.trim().length >= 2 ? (
                      <div className="px-4 py-3 text-sm text-muted-foreground">No results found. Try a different search term.</div>
                    ) : (
                      <div className="max-h-[220px] overflow-y-auto">
                        {locResults.map((suggestion, i) => {
                          const title = getPlaceSuggestionText(suggestion);
                          return (
                            <button
                              key={`${suggestion.placePrediction?.placeId ?? title}-${i}`}
                              onClick={() => void handleLocResultSelect(suggestion)}
                              className="w-full flex items-start gap-3 px-4 py-3.5 text-left hover:bg-muted/40 transition-colors border-b border-border/10 last:border-0"
                            >
                              <div className="w-9 h-9 rounded-full bg-muted/60 flex items-center justify-center shrink-0 mt-0.5">
                                <MapPin className="w-4 h-4 text-muted-foreground" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-foreground">{title}</p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Persistent Use Current Location button */}
              <button
                type="button"
                onClick={handleAutoFillLocation}
                disabled={geoFilling || !mapsReady}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl border-2 border-primary/20 bg-primary/5 hover:bg-primary/10 hover:border-primary/40 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                data-testid="button-use-current-location"
              >
                {geoFilling || (!mapsReady && !mapsLoadError) ? (
                  <Loader2 className="w-5 h-5 text-primary animate-spin shrink-0" />
                ) : (
                  <Navigation className="w-5 h-5 text-primary shrink-0" />
                )}
                <div className="text-left flex-1">
                  <p className="text-sm font-semibold text-primary leading-tight">
                    {geoFilling
                      ? "Detecting location..."
                      : !mapsReady && !mapsLoadError
                        ? "Loading Google Maps..."
                        : "Use current location"}
                  </p>
                  <p className="text-xs text-muted-foreground">Auto-fill area & pincode</p>
                </div>
              </button>
              {mapsLoadError && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{mapsErrorMessage}</span>
                </div>
              )}

              {geoFillStatus === "success" && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-green-50 border border-green-200 text-green-700 text-xs">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{geoFillMessage}</span>
                </div>
              )}
              {geoFillStatus === "error" && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{geoFillMessage}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-border/40" />
              <span className="text-xs text-muted-foreground font-medium">or enter manually</span>
              <div className="flex-1 h-px bg-border/40" />
            </div>

            {/* Contact Info */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Full Name *</Label>
                <Input
                  value={addForm.name}
                  onChange={e => setAddForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="Recipient name"
                  className="rounded-xl h-11 border-border/60"
                  data-testid="input-address-name"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Phone *</Label>
                <Input
                  value={addForm.phone}
                  onChange={e => setAddForm(f => ({ ...f, phone: e.target.value }))}
                  placeholder="10-digit number"
                  type="tel"
                  className="rounded-xl h-11 border-border/60"
                  data-testid="input-address-phone"
                />
              </div>
            </div>

            {/* Address type */}
            <div className="flex gap-2">
              {TYPE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAddForm(f => ({ ...f, type: opt.value }))}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold border-2 transition-all ${
                    addForm.type === opt.value
                      ? "bg-foreground text-white border-foreground"
                      : "bg-white text-muted-foreground border-border/50 hover:border-foreground/30"
                  }`}
                >
                  {opt.icon} {opt.label}
                </button>
              ))}
            </div>

            {addForm.type === "other" && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Save As *</Label>
                <Input
                  value={addForm.label}
                  onChange={e => setAddForm(f => ({ ...f, label: e.target.value }))}
                  placeholder="e.g. Parents Home, Gym"
                  className="rounded-xl h-11 border-border/60"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Building / Floor *</Label>
              <Input
                value={addForm.building}
                onChange={e => setAddForm(f => ({ ...f, building: e.target.value }))}
                placeholder="e.g. Wing A, Flat 402"
                className="rounded-xl h-11 border-border/60"
                data-testid="input-address-building"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Street</Label>
              <Input
                value={addForm.street}
                onChange={e => setAddForm(f => ({ ...f, street: e.target.value }))}
                placeholder="e.g. MG Road"
                className="rounded-xl h-11 border-border/60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Area/City *</Label>
                <SearchableCityAreaSelect
                  id="legacy-address-area-city"
                  value={addForm.cityArea || addForm.area}
                  options={cityAreas}
                  onValueChange={(value) => {
                    const option = findCityAreaOption(cityAreas, value);
                    setAddForm((form) => ({
                      ...form,
                      area: option?.name ?? "",
                      cityArea: option?.name ?? "",
                      city: option?.name ?? "",
                    }));
                    setSelectedCityArea(option?.name ?? null);
                  }}
                  placeholder="Choose area/city"
                  className="h-11 rounded-xl border-border/60"
                  testId="select-address-area-city"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Pincode *</Label>
                <Input
                  value={addForm.pincode}
                  onChange={e => setAddForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                  placeholder="400001"
                  type="tel"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  className="rounded-xl h-11 border-border/60"
                />
              </div>
            </div>

          </div>

          <div className="px-6 py-5 border-t border-border/30 flex gap-3 shrink-0">
            <Button variant="outline" onClick={() => setShowAddForm(false)} className="flex-1 rounded-xl h-12">
              Cancel
            </Button>
            <Button
              onClick={saveAddress}
              disabled={isSavingAddress}
              className="flex-1 rounded-xl h-12 font-bold bg-primary text-white"
              data-testid="button-save-address"
            >
              {isSavingAddress ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Saving...</> : "Save Address"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

    </>
  );
}
