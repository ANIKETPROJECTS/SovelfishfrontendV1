import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCustomer } from "@/context/CustomerContext";
import { apiRequest } from "@/lib/queryClient";
import { CustomerAddressFields } from "@/components/storefront/CustomerAddressFields";
import type { CustomerAddressDraft } from "@/components/storefront/CustomerAddressFields";
import { CuttingMethodSelector } from "@/components/storefront/CuttingMethodSelector";
import {
  normalizeCustomerAddressDraft,
  validateCustomerAddressDraft,
} from "@/lib/customerAddressForm";
import { isValidCuttingMethodSelection, normalizeCuttingMethods } from "@shared/cuttingMethods";

type QuickOrderProduct = {
  optionKey: string;
  name: string;
  category?: string | null;
  subCategory?: string | null;
  cuttingMethods: string[];
  weight?: string | number | null;
  unit?: string | null;
  price: number;
  availableQuantity: number;
};

type QuickOrderArea = {
  name: string;
  charge: number;
  deliveryCharge: number;
};

type QuickOrderCatalog = {
  products: QuickOrderProduct[];
  areas: QuickOrderArea[];
  deliveryDate: string;
  deliveryWindow: QuickOrderDeliveryWindow;
};

type QuickOrderDeliveryWindow = "within_one_hour" | "next_morning";

type QuickOrderCustomer = {
  deliveryAddress: CustomerAddressDraft;
};

const EMPTY_DELIVERY_ADDRESS: CustomerAddressDraft = {
  name: "",
  phone: "",
  building: "",
  street: "",
  area: "",
  cityArea: "",
  city: "",
  pincode: "",
  type: "house",
  label: "Home",
  instructions: "",
};

type VerificationValues = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill: { name: string; email?: string; contact: string };
  handler: (response: VerificationValues) => void;
  modal?: { ondismiss?: () => void };
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => {
      open: () => void;
      on: (event: string, callback: (response: any) => void) => void;
    };
  }
}

const formatRupees = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);

function formatProductPrice(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(safeAmount) ? 0 : 2,
  }).format(safeAmount);
}

function formatReceiptDate(value: string): string {
  if (!value) return "";
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatProductWeight(weight: string | number | null | undefined, unit: string | null | undefined): string {
  const weightText = String(weight ?? "").trim();
  const unitText = String(unit ?? "").trim();
  if (!weightText) return unitText;
  if (!unitText || weightText.toLowerCase().endsWith(unitText.toLowerCase())) return weightText;
  return `${weightText} ${unitText}`;
}

async function readJsonResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload?.message === "string"
      ? payload.message
      : `Request failed (${response.status}).`;
    throw Object.assign(new Error(message), {
      status: response.status,
      code: payload?.code,
    });
  }
  return payload as T;
}

async function loadRazorpayCheckout(): Promise<boolean> {
  if (window.Razorpay) return true;
  const existing = document.querySelector<HTMLScriptElement>(
    'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
  );
  if (existing) {
    return new Promise((resolve) => {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      if (window.Razorpay) resolve(true);
    });
  }
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function isVerificationPending(payload: any): boolean {
  const status = String(
    payload?.status ?? payload?.state ?? payload?.paymentStatus ?? payload?.orderStatus ?? "",
  ).toLowerCase();
  return payload?.processing === true ||
    ["pending", "processing", "captured_pending_order"].includes(status);
}

function categoryForProduct(product: QuickOrderProduct): string {
  const productCategory = product.category?.trim();
  if (productCategory) return productCategory;
  const subCategory = product.subCategory?.trim();
  if (subCategory) return subCategory;

  const explicitCategory = product.name.split(/\s(?:—|–|-|\||:|\/)\s/)[0]?.trim();
  if (explicitCategory && explicitCategory !== product.name.trim()) return explicitCategory;

  const name = product.name.toLowerCase();
  const categories: Array<[RegExp, string]> = [
    [/\b(prawns?|shrimp)\b/, "Prawns"],
    [/\b(crabs?)\b/, "Crabs"],
    [/\b(squid|cuttlefish)\b/, "Squid & cuttlefish"],
    [/\b(lobsters?)\b/, "Lobster"],
    [/\b(mussels?|oysters?|clams?)\b/, "Shellfish"],
    [/\b(fish)\b/, "Fish"],
  ];
  return categories.find(([pattern]) => pattern.test(name))?.[1] ?? "Other seafood";
}

function QuickOrder() {
  const {
    customer: signedInCustomer,
    isLoading: isCustomerLoading,
    openLoginModal,
  } = useCustomer();
  const [catalog, setCatalog] = useState<QuickOrderCatalog | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [selectedCuttingMethods, setSelectedCuttingMethods] = useState<Record<string, string[]>>({});
  const [customer, setCustomer] = useState<QuickOrderCustomer>({
    deliveryAddress: { ...EMPTY_DELIVERY_ADDRESS },
  });
  const [step, setStep] = useState<"products" | "details" | "pay">("products");
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [cuttingMethodError, setCuttingMethodError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingVerification, setPendingVerification] = useState<VerificationValues | null>(null);
  const [pendingTotal, setPendingTotal] = useState<number | null>(null);
  const [pendingDeliveryDate, setPendingDeliveryDate] = useState("");
  const [pendingDeliveryWindow, setPendingDeliveryWindow] = useState<QuickOrderDeliveryWindow | null>(null);
  const [isAreaPickerOpen, setIsAreaPickerOpen] = useState(false);
  const [orderId, setOrderId] = useState("");
  const verificationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paymentCallbackReceived = useRef(false);
  const checkoutAttemptId = useRef("");
  const alive = useRef(true);
  const prefilledCustomerId = useRef("");

  const refreshCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setError("");
    try {
      const response = await apiRequest("GET", "/api/public/quick-order/catalog");
      const payload = await readJsonResponse<any>(response);
      if (!Array.isArray(payload?.products) || !Array.isArray(payload?.areas)) {
        throw new Error("The guest checkout catalog is not available from this server yet.");
      }
      if (payload.deliveryWindow !== "within_one_hour" && payload.deliveryWindow !== "next_morning") {
        throw new Error("Delivery timing is not available from this server yet.");
      }
      const products = payload.products.filter((product: any) =>
        typeof product?.optionKey === "string" &&
        product.optionKey.length > 0 &&
        typeof product?.name === "string" &&
        Number.isFinite(Number(product?.price)) &&
        Number.isFinite(Number(product?.availableQuantity)) &&
        Number(product.availableQuantity) > 0,
      ).map((product: any) => ({
        optionKey: product.optionKey,
        name: product.name,
        category: typeof product.category === "string" ? product.category : null,
        subCategory: typeof product.subCategory === "string" ? product.subCategory : null,
        cuttingMethods: normalizeCuttingMethods(product.cuttingMethods),
        weight: product.weight ?? null,
        unit: product.unit ?? null,
        price: Number(product.price),
        availableQuantity: Math.max(0, Math.floor(Number(product.availableQuantity))),
      }));
      setCatalog({
        products,
        areas: payload.areas.filter((area: any) =>
          typeof area?.name === "string" &&
          Number.isFinite(Number(area?.deliveryCharge ?? area?.charge)),
        ).map((area: any) => ({
          name: area.name,
          charge: Number(area.charge ?? area.deliveryCharge),
          deliveryCharge: Number(area.deliveryCharge ?? area.charge),
        })),
        deliveryDate: typeof payload.deliveryDate === "string" ? payload.deliveryDate : "",
        deliveryWindow: payload.deliveryWindow,
      });
      setQuantities((previous) => {
        const next: Record<string, number> = {};
        for (const product of products) {
          next[product.optionKey] = Math.min(
            previous[product.optionKey] ?? 0,
            product.availableQuantity,
          );
        }
        return next;
      });
      setSelectedCuttingMethods((previous) => {
        const next: Record<string, string[]> = {};
        for (const product of products) {
          const selection = previous[product.optionKey] ?? [];
          if (isValidCuttingMethodSelection(selection, product.cuttingMethods)) {
            next[product.optionKey] = selection;
          }
        }
        return next;
      });
    } catch (cause: any) {
      setError(cause?.message ?? "The product list could not be loaded. Please try again.");
      setCatalog(null);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void refreshCatalog();
    return () => {
      alive.current = false;
      if (verificationTimer.current) clearTimeout(verificationTimer.current);
    };
  }, [refreshCatalog]);

  useEffect(() => {
    if (!signedInCustomer || !catalog || prefilledCustomerId.current === signedInCustomer.id) return;

    const rawRegisteredPhone = String(signedInCustomer.phone ?? "").replace(/\D/g, "");
    const registeredPhone =
      rawRegisteredPhone.length === 12 && rawRegisteredPhone.startsWith("91")
        ? rawRegisteredPhone.slice(2)
        : rawRegisteredPhone;
    if (!/^[6-9]\d{9}$/.test(registeredPhone)) return;

    const currentAddress = customer.deliveryAddress;
    const enteredPhone = currentAddress.phone.replace(/\D/g, "");
    if (enteredPhone && enteredPhone !== registeredPhone) return;

    const savedAddresses = signedInCustomer.addresses ?? [];
    const savedAddress = [...savedAddresses].reverse().find((address) =>
      catalog.areas.some((area) =>
        area.name === (address.cityArea || address.area),
      ),
    ) ?? savedAddresses.at(-1);
    const savedArea = savedAddress
      ? catalog.areas.find((area) =>
          area.name === (savedAddress.cityArea || savedAddress.area),
        )?.name ?? ""
      : "";
    const savedAddressDraft: Partial<CustomerAddressDraft> = savedAddress
      ? {
          name: savedAddress.name,
          phone: savedAddress.phone,
          building: savedAddress.building,
          street: savedAddress.street,
          area: savedArea,
          cityArea: savedArea,
          city: savedArea,
          pincode: savedAddress.pincode,
          type: savedAddress.type,
          label: savedAddress.label,
          instructions: savedAddress.instructions,
          latitude: savedAddress.latitude,
          longitude: savedAddress.longitude,
        }
      : {};

    setCustomer((current) => {
      const currentForm = current.deliveryAddress;
      const phone = currentForm.phone.replace(/\D/g, "");
      if (phone && phone !== registeredPhone) return current;
      return {
        deliveryAddress: {
          ...EMPTY_DELIVERY_ADDRESS,
          ...savedAddressDraft,
          ...currentForm,
          name: currentForm.name.trim() || savedAddress?.name || signedInCustomer.name || "",
          phone: currentForm.phone || registeredPhone,
          building: currentForm.building || savedAddress?.building || "",
          street: currentForm.street || savedAddress?.street || "",
          area: currentForm.area || savedArea,
          cityArea: currentForm.cityArea || savedArea,
          city: currentForm.city || savedArea,
          pincode: currentForm.pincode || savedAddress?.pincode || "",
          type: savedAddress?.type ?? currentForm.type ?? "house",
          label: savedAddress?.label || currentForm.label || "Home",
          instructions: currentForm.instructions || savedAddress?.instructions || "",
          latitude: currentForm.latitude ?? savedAddress?.latitude,
          longitude: currentForm.longitude ?? savedAddress?.longitude,
        },
      };
    });
    prefilledCustomerId.current = signedInCustomer.id;
  }, [catalog, customer.deliveryAddress.phone, signedInCustomer]);

  const selectedProducts = useMemo(
    () => (catalog?.products ?? []).filter((product) => (quantities[product.optionKey] ?? 0) > 0),
    [catalog, quantities],
  );
  const subtotal = selectedProducts.reduce(
    (sum, product) => sum + product.price * (quantities[product.optionKey] ?? 0),
    0,
  );
  const selectedArea = catalog?.areas.find((area) =>
    area.name === customer.deliveryAddress.cityArea,
  ) ?? null;
  const missingCuttingProduct = selectedProducts.find((product) =>
    product.cuttingMethods.length > 0 &&
    !isValidCuttingMethodSelection(
      selectedCuttingMethods[product.optionKey] ?? [],
      product.cuttingMethods,
    ),
  );
  const deliveryCharge = Number(selectedArea?.deliveryCharge ?? selectedArea?.charge ?? 0);
  const estimatedTotal = subtotal + deliveryCharge;
  const productGroups = useMemo(() => {
    const groups = new Map<string, QuickOrderProduct[]>();
    for (const product of catalog?.products ?? []) {
      const category = categoryForProduct(product);
      groups.set(category, [...(groups.get(category) ?? []), product]);
    }
    return Array.from(groups.entries());
  }, [catalog]);

  const setQuantity = (product: QuickOrderProduct, nextQuantity: number) => {
    const capped = Math.max(0, Math.min(product.availableQuantity, Math.floor(nextQuantity)));
    setQuantities((current) => ({ ...current, [product.optionKey]: capped }));
    setCuttingMethodError("");
  };

  const continueToDetails = () => {
    if (selectedProducts.length === 0) return;
    if (missingCuttingProduct) {
      setCuttingMethodError(
        `Please select a cutting method for ${missingCuttingProduct.name} before continuing.`,
      );
      return;
    }
    setCuttingMethodError("");
    setError("");
    setStep("details");
  };

  const setDeliveryAddress = (deliveryAddress: CustomerAddressDraft) => {
    setCustomer((current) => ({ ...current, deliveryAddress }));
  };

  const beginVerification = useCallback(async (
    values: VerificationValues,
    attempt = 0,
  ): Promise<void> => {
    if (!alive.current) return;
    setPendingVerification(values);
    setSubmitting(true);
    setError("");
    setNotice("Payment received. Confirming your order…");
    try {
      const response = await apiRequest(
        "POST",
        "/api/public/quick-order/verify-payment",
        values,
      );
      const result = await readJsonResponse<any>(response);
      if (typeof result?.orderId === "string" && result.orderId.trim()) {
        if (!alive.current) return;
        if (typeof result.deliveryDate === "string") setPendingDeliveryDate(result.deliveryDate);
        if (result.deliveryWindow === "within_one_hour" || result.deliveryWindow === "next_morning") {
          setPendingDeliveryWindow(result.deliveryWindow);
        }
        setOrderId(result.orderId);
        setPendingVerification(null);
        setNotice("");
        setError("");
        setSubmitting(false);
        return;
      }
      if (isVerificationPending(result)) {
        setError("");
        setNotice("Your payment is being confirmed. We’ll keep checking without starting another payment.");
        setSubmitting(false);
        if (attempt < 10 && alive.current) {
          verificationTimer.current = setTimeout(() => {
            void beginVerification(values, attempt + 1);
          }, 3000);
        }
        return;
      }
      throw new Error(result?.message ?? "We could not confirm the order yet.");
    } catch (cause: any) {
      if (!alive.current) return;
      setNotice("We’re still checking your payment. Do not pay again while this check is pending.");
      setError(cause?.message ?? "Order confirmation is taking longer than expected.");
      setSubmitting(false);
      if (attempt < 10 && alive.current) {
        verificationTimer.current = setTimeout(() => {
          void beginVerification(values, attempt + 1);
        }, 3000);
      }
    }
  }, []);

  const openPayment = async () => {
    if (!catalog || !selectedArea || selectedProducts.length === 0) return;
    if (missingCuttingProduct) {
      setError(`Choose one cutting method for ${missingCuttingProduct.name} before continuing.`);
      return;
    }
    const addressValidation = validateCustomerAddressDraft(customer.deliveryAddress, {
      cityAreas: catalog.areas,
      isCityAreasLoading: loadingCatalog,
      cityAreasError: catalog.areas.length === 0
        ? "No active delivery areas are configured for this store."
        : null,
    });
    if (addressValidation) {
      setError(
        addressValidation.description
          ? `${addressValidation.title}. ${addressValidation.description}`
          : addressValidation.title,
      );
      return;
    }
    const normalizedAddress = normalizeCustomerAddressDraft(
      customer.deliveryAddress,
      catalog.areas,
    );
    if (!normalizedAddress) {
      setError("Choose an active delivery area.");
      return;
    }
    const fullAddress = [
      normalizedAddress.building,
      normalizedAddress.street,
      normalizedAddress.area,
      normalizedAddress.pincode,
    ].filter(Boolean).join(", ");
    const deliveryAddressDetail = {
      ...normalizedAddress,
      cityArea: selectedArea.name,
      city: selectedArea.name,
    };
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const scriptReady = await loadRazorpayCheckout();
      if (!scriptReady || !window.Razorpay) {
        throw new Error("Secure payment could not be loaded. Check your connection and try again.");
      }
      const response = await apiRequest(
        "POST",
        "/api/public/quick-order/checkouts",
        {
          customer: {
            name: normalizedAddress.name,
            phone: normalizedAddress.phone,
            address: fullAddress,
            cityArea: selectedArea.name,
            deliveryAddressDetail,
          },
          items: selectedProducts.map((product) => ({
            optionKey: product.optionKey,
            quantity: quantities[product.optionKey],
            cuttingMethods: selectedCuttingMethods[product.optionKey] ?? [],
          })),
        },
        {
          "Idempotency-Key": checkoutAttemptId.current || (
            checkoutAttemptId.current = window.crypto.randomUUID()
          ),
        },
      );
      const checkout = await readJsonResponse<any>(response);
      const key = checkout?.razorpayKeyId;
      const razorpayOrderId = checkout?.razorpayOrderId;
      const amount = Number(checkout?.amount);
      const currency = String(checkout?.currency ?? "INR");
      if (
        typeof key !== "string" || !key ||
        typeof razorpayOrderId !== "string" || !razorpayOrderId ||
        !Number.isInteger(amount) || amount <= 0
      ) {
        throw new Error("The payment service returned an incomplete checkout. Please try again.");
      }
      const serverTotal = Number.isFinite(Number(checkout.total))
        ? Number(checkout.total)
        : amount / 100;
      setPendingTotal(serverTotal);
      setPendingDeliveryDate(
        typeof checkout.deliveryDate === "string" ? checkout.deliveryDate : catalog.deliveryDate,
      );
      setPendingDeliveryWindow(
        checkout.deliveryWindow === "next_morning" || checkout.deliveryWindow === "within_one_hour"
          ? checkout.deliveryWindow
          : null,
      );
      setStep("pay");
      paymentCallbackReceived.current = false;

      const payment = new window.Razorpay({
        key,
        order_id: razorpayOrderId,
        amount,
        currency,
        name: "Fresh Stock Xchange",
        description: "Quick order",
        prefill: {
          name: normalizedAddress.name,
          contact: normalizedAddress.phone,
        },
        handler: (values) => {
          paymentCallbackReceived.current = true;
          void beginVerification(values);
        },
        modal: {
          ondismiss: () => {
            if (!alive.current || paymentCallbackReceived.current) return;
            setNotice("Payment window closed. You can return to Pay when ready.");
            setSubmitting(false);
          },
        },
      });
      payment.on("payment.failed", (failure) => {
        if (!alive.current) return;
        paymentCallbackReceived.current = false;
        checkoutAttemptId.current = "";
        setNotice("");
        setError(failure?.error?.description ?? "Payment did not complete. You can try again.");
        setSubmitting(false);
      });
      payment.open();
    } catch (cause: any) {
      if (!alive.current) return;
      if (cause?.status === 409 || cause?.code === "STOCK_UNAVAILABLE") {
        checkoutAttemptId.current = "";
        await refreshCatalog();
        setStep("products");
        setError("Availability changed. We refreshed the catalog; please review your quantities.");
      } else {
        if (["PAYMENT_ATTEMPT_TERMINAL", "CHECKOUT_CHANGED"].includes(cause?.code)) {
          checkoutAttemptId.current = "";
        }
        setError(cause?.message ?? "Checkout could not be started. Please try again.");
      }
      setSubmitting(false);
    }
  };

  const retryVerification = () => {
    if (!pendingVerification || submitting) return;
    if (verificationTimer.current) clearTimeout(verificationTimer.current);
    void beginVerification(pendingVerification);
  };

  const steps = [
    { key: "products", label: "Products" },
    { key: "details", label: "Details" },
    { key: "pay", label: "Pay" },
  ] as const;

  const receiptSubtotal = selectedProducts.reduce(
    (sum, product) => sum + product.price * (quantities[product.optionKey] ?? 0),
    0,
  );
  const receiptDeliveryCharge = Math.max(0, (pendingTotal ?? estimatedTotal) - receiptSubtotal);
  const address = customer.deliveryAddress;
  const addressLine = [
    address.building,
    address.street,
    address.area && address.area !== address.cityArea ? address.area : "",
    address.cityArea || address.city,
    address.pincode,
  ].filter(Boolean).join(", ");
  const phoneDigits = address.phone.replace(/\D/g, "").slice(-10);
  const whatsappPhone = phoneDigits.length === 10 ? `+91 ${phoneDigits}` : address.phone;
  const stepSubtitle = step === "products"
    ? "Choose fish weight and cutting method"
    : step === "details"
      ? ""
      : "Review your order and pay";

  if (orderId) {
    return (
      <main
        className="quick-order-page min-h-[100dvh] bg-[#f4f7f4] px-3 py-7 text-[#1B324D] sm:px-6 sm:py-10"
        style={{ fontFamily: "'Poppins', sans-serif" }}
      >
        <div className="mx-auto w-full max-w-xl space-y-4">
          <p className="mb-5 text-center text-2xl font-bold text-black">Fresh Stock Xchange</p>
          <section className="rounded-2xl border border-emerald-100 bg-white p-6 text-center shadow-sm">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-xl font-bold text-emerald-700" aria-hidden="true">✓</div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">Payment successful</p>
            <h1 className="mt-1 text-2xl font-semibold">Order confirmed</h1>
            <p className="mt-2 text-sm text-slate-600">Order number</p>
            <p className="mt-0.5 font-semibold tracking-wide">{orderId}</p>
          </section>

          <section aria-labelledby="quick-order-receipt-title" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 id="quick-order-receipt-title" className="text-lg font-semibold">Order receipt</h2>
            <div className="mt-4 divide-y divide-slate-100">
              {selectedProducts.map((product) => {
                const quantity = quantities[product.optionKey] ?? 0;
                return (
                  <div key={product.optionKey} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="font-medium">{product.name}</p>
                      <p className="mt-0.5 text-sm text-slate-600">
                        {formatProductWeight(product.weight, product.unit)} · {formatRupees(product.price)} each × {quantity}
                      </p>
                    </div>
                    <p className="shrink-0 font-semibold tabular-nums">
                      {formatRupees(product.price * quantity)}
                    </p>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm">
              <p className="flex justify-between gap-4 text-slate-600">
                <span>Items</span><span className="tabular-nums">{formatRupees(receiptSubtotal)}</span>
              </p>
              <p className="flex justify-between gap-4 text-slate-600">
                <span>Delivery</span><span className="tabular-nums">{formatRupees(receiptDeliveryCharge)}</span>
              </p>
              <p className="flex justify-between gap-4 border-t border-slate-100 pt-3 text-base font-bold">
                <span>Paid total</span><span className="tabular-nums">{formatRupees(pendingTotal ?? estimatedTotal)}</span>
              </p>
            </div>
          </section>

          <section aria-labelledby="quick-order-delivery-title" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 id="quick-order-delivery-title" className="font-semibold">Delivery details</h2>
            <p className="mt-2 text-sm font-semibold text-[#1d594d]">
              {pendingDeliveryWindow === "next_morning"
                ? "Expected tomorrow, 9:00–10:00 AM"
                : pendingDeliveryWindow === "within_one_hour"
                  ? "Expected within 1 hour"
                  : "Estimated delivery"}
            </p>
            {pendingDeliveryDate && (
              <p className="mt-1 text-sm text-slate-600">Delivery date: {formatReceiptDate(pendingDeliveryDate)}</p>
            )}
            <div className="mt-4 border-t border-slate-100 pt-4">
              <p className="font-medium">{address.name}</p>
              <p className="mt-1 text-sm text-slate-600">{whatsappPhone}</p>
              <p className="mt-1 text-sm leading-6 text-slate-600">{addressLine}</p>
            </div>
          </section>

          <section aria-label="WhatsApp dispatch updates" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="font-semibold text-emerald-900">Dispatch updates on WhatsApp</p>
            <p className="mt-1 text-sm leading-6 text-emerald-900">
              When your order is out for delivery, we’ll send the dispatch update to {whatsappPhone}.
            </p>
          </section>

          <a href="/" className="block rounded-xl bg-[#1B324D] px-4 py-3 text-center text-sm font-semibold text-white">
            Continue shopping
          </a>
        </div>
      </main>
    );
  }

  return (
    <main
      className={`quick-order-page min-h-[100dvh] bg-[#f4f7f4] px-3 pb-12 pt-6 text-black sm:px-6 sm:pt-8 ${step === "products" && catalog ? "pb-44" : step === "details" ? "pb-36" : ""}`}
      style={{ fontFamily: "'Poppins', sans-serif" }}
    >
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-5 text-center">
          <p className="text-2xl font-bold text-black sm:text-3xl">Fresh Stock Xchange</p>
        </header>

        <nav aria-label="Checkout steps" className="mb-3 grid grid-cols-3 gap-2">
          {steps.map((item, index) => {
            const active = item.key === step;
            const completed = steps.findIndex((entry) => entry.key === step) > index;
            return (
              <div
                key={item.key}
                aria-current={active ? "step" : undefined}
                 className={`border-b-2 pb-2 text-center text-sm ${active ? "border-[#1B324D] font-semibold text-[#1B324D]" : completed ? "border-[#59C39E] text-[#1B324D]" : "border-slate-200 text-slate-400"}`}
              >
                {item.label}
              </div>
            );
          })}
        </nav>

        {stepSubtitle && (
          <h1 className="mx-auto mb-5 max-w-xs text-center text-sm font-medium leading-5 text-black">{stepSubtitle}</h1>
        )}

        {step === "products" && (
          <section aria-labelledby="quick-order-products-title">
            <h2 id="quick-order-products-title" className="sr-only">Choose products</h2>
            {loadingCatalog ? (
                <div role="status" className="space-y-3 py-3">
                  {[0, 1, 2].map((item) => <div key={item} className="h-[72px] animate-pulse rounded-xl bg-[#e7eeea]" />)}
                  <span className="sr-only">Loading products…</span>
                </div>
            ) : catalog ? (
              <>
                {catalog.products.length === 0 ? (
                   <p className="rounded-xl border border-[#dce6df] bg-white p-5 text-sm text-[#526b68]">No products are available right now.</p>
                ) : (
                   <>
                      <div className="space-y-4">
                     {productGroups.map(([category, products]) => {
                       const collapsed = collapsedCategories[category] ?? false;
                       return (
                           <section key={category} className="overflow-hidden rounded-lg border border-[#dce6df] bg-white shadow-[0_3px_14px_rgba(24,59,67,0.06)]">
                           <h3>
                             <button
                               type="button"
                               aria-expanded={!collapsed}
                               aria-controls={`category-${category.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}
                               onClick={() => setCollapsedCategories((current) => ({ ...current, [category]: !collapsed }))}
                                className="flex min-h-14 w-full items-center justify-between px-4 text-left text-base font-semibold text-black sm:px-6 sm:text-lg"
                             >
                                <span>{category}<span className="ml-2 text-sm font-medium text-black">({products.length})</span></span>
                               <span className={`text-[#397b68] transition-transform ${collapsed ? "-rotate-90" : "rotate-0"}`} aria-hidden="true">⌄</span>
                             </button>
                           </h3>
                           {!collapsed && (
                             <ul id={`category-${category.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`} className="divide-y divide-[#edf1ee] border-t border-[#edf1ee]">
                                {products.map((product) => {
                                 const quantity = quantities[product.optionKey] ?? 0;
                                  const weightLabel = formatProductWeight(product.weight, product.unit);
                                 return (
                                       <li key={product.optionKey} className="px-3 py-3 sm:px-6 sm:py-4">
                                          <div className="flex min-h-10 items-center justify-between gap-1">
                                           <p className="min-w-0 max-w-[54%] truncate text-[14px] font-semibold text-black sm:text-base" title={product.name}>{product.name}</p>
                                           <span className="shrink-0 whitespace-nowrap text-[14px] font-medium text-black sm:text-base">{weightLabel || "—"}</span>
                                           <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold tabular-nums text-black sm:text-base">{formatProductPrice(product.price)}</span>
                                          {quantity === 0 ? (
                                            <button
                                              type="button"
                                              aria-label={`Add one ${product.name}`}
                                              onClick={() => setQuantity(product, quantity + 1)}
                                              disabled={quantity >= product.availableQuantity}
                                              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#1B324D] bg-[#1B324D] text-lg font-semibold leading-none text-white transition-colors hover:bg-[#294666] disabled:opacity-40"
                                            >+</button>
                                          ) : (
                                            <div className="flex shrink-0 items-center gap-1">
                                              <button
                                                type="button"
                                                aria-label={`Remove one ${product.name}`}
                                                onClick={() => setQuantity(product, quantity - 1)}
                                                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-300 bg-white text-base font-semibold leading-none text-black transition-colors hover:bg-slate-100"
                                              >−</button>
                                              <span className="min-w-4 text-center text-sm font-semibold tabular-nums text-black" aria-live="polite">{quantity}</span>
                                              <button
                                                type="button"
                                                aria-label={`Add one ${product.name}`}
                                                onClick={() => setQuantity(product, quantity + 1)}
                                                disabled={quantity >= product.availableQuantity}
                                              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#1B324D] bg-[#1B324D] text-lg font-semibold leading-none text-white transition-colors hover:bg-[#294666] disabled:opacity-40"
                                              >+</button>
                                            </div>
                                          )}
                                        </div>
                                      {quantity > 0 && product.cuttingMethods.length > 0 && (
                                          <div className="mt-2 border-t border-[#edf1ee] pt-2">
                                           <p className="mb-1 text-xs font-medium text-[#1B324D]">
                                              Select cutting method <span aria-hidden="true">*</span>
                                            </p>
                                          <CuttingMethodSelector
                                            methods={product.cuttingMethods}
                                            selectedMethods={selectedCuttingMethods[product.optionKey] ?? []}
                                            onChange={(methods) => {
                                              setSelectedCuttingMethods((current) => ({
                                                ...current,
                                                [product.optionKey]: methods,
                                              }));
                                              setCuttingMethodError("");
                                            }}
                                            compact
                                             dense
                                            title={`Cutting method for ${product.name}`}
                                          />
                                        </div>
                                      )}
                                   </li>
                                 );
                               })}
                             </ul>
                           )}
                         </section>
                       );
                     })}
                     </div>
                     {missingCuttingProduct && (
                       <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                         Choose one cutting method for {missingCuttingProduct.name} before continuing.
                       </p>
                     )}
                   </>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => void refreshCatalog()}
                disabled={loadingCatalog}
                className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold"
              >
                Try loading products again
              </button>
            )}
          </section>
        )}

        {step === "details" && (
          <form
            id="quick-order-details-form"
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void openPayment();
            }}
          >
            <label className="block space-y-1">
              <span className="text-xs text-[#80634e]">Phone *</span>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                maxLength={10}
                required
                value={customer.deliveryAddress.phone}
                onChange={(event) => setDeliveryAddress({
                  ...customer.deliveryAddress,
                  phone: event.target.value.replace(/\D/g, "").slice(0, 10),
                })}
                placeholder="10-digit mobile number"
                className="h-10 w-full rounded-xl border border-[#d9c1ac] bg-white px-3 text-sm text-[#542813] placeholder:text-[#9b806c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8651b]"
                data-testid="input-quick-order-phone"
              />
            </label>
            {!isCustomerLoading &&
              !signedInCustomer &&
              /^[6-9]\d{9}$/.test(customer.deliveryAddress.phone) && (
                <button
                  type="button"
                  onClick={() => openLoginModal(customer.deliveryAddress.phone)}
                  className="-mt-2 text-left text-xs font-semibold text-[#1B324D] underline underline-offset-2"
                >
                  Verify number to fill saved details
                </button>
              )}
            <CustomerAddressFields
              form={customer.deliveryAddress}
              onChange={setDeliveryAddress}
              cityAreas={catalog?.areas ?? []}
              isCityAreasLoading={loadingCatalog}
              cityAreasError={catalog?.areas.length
                ? null
                : "No active delivery areas are configured for this store."}
              onRetryCityAreas={() => void refreshCatalog()}
              areaSelectId="quick-order-city-area"
              showPhone={false}
              showAddressType={false}
              compact
              areaPopoverSide="bottom"
              onAreaSelectOpenChange={setIsAreaPickerOpen}
            />
            {selectedArea && (
              <div aria-label="Order summary" className="space-y-2 rounded-sm border border-[#dce6df] bg-white p-4 text-sm">
                <div className="space-y-2">
                  {selectedProducts.map((product) => {
                    const quantity = quantities[product.optionKey] ?? 0;
                    const weightLabel = formatProductWeight(product.weight, product.unit);
                    return (
                      <div key={product.optionKey} className="flex justify-between gap-3">
                        <span className="min-w-0">
                          {product.name}
                          {weightLabel && <span className="text-black"> · {weightLabel}</span>}
                          {quantity > 1 && <span className="text-black"> × {quantity}</span>}
                        </span>
                        <span className="shrink-0">{formatRupees(product.price * quantity)}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between gap-3"><span>Delivery</span><span>{formatRupees(deliveryCharge)}</span></div>
                <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 font-semibold"><span>Estimated total</span><span>{formatRupees(estimatedTotal)}</span></div>
                {catalog?.deliveryDate && (
                  <p className="pt-1 text-xs leading-5 text-slate-600">
                    Delivery date: {catalog.deliveryDate} · Delivery time: {catalog.deliveryWindow === "next_morning" ? "9:00–10:00 AM" : "Within 1 hour"}
                  </p>
                )}
              </div>
            )}
          </form>
        )}

        {step === "pay" && (
          <section className="rounded-xl border border-slate-200 p-5">
            {pendingVerification ? (
              <>
                <h2 className="font-semibold">Confirming your order</h2>
                <p role="status" className="mt-2 text-sm text-slate-600">{notice}</p>
                {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
                {pendingTotal != null && (
                  <p className="mt-4 flex justify-between font-semibold">
                    <span>Total</span><span>{formatRupees(pendingTotal)}</span>
                  </p>
                )}
                {pendingDeliveryDate && <p className="mt-2 text-sm text-slate-500">Delivery: {pendingDeliveryDate}</p>}
                <button
                  type="button"
                  onClick={retryVerification}
                  disabled={submitting}
                  className="mt-5 min-h-12 w-full rounded-lg bg-[#1B324D] px-4 font-semibold text-white disabled:opacity-50"
                >
                  {submitting ? "Checking…" : "Check payment status"}
                </button>
              </>
            ) : (
              <>
                <h2 className="font-semibold">Ready to pay</h2>
                <p className="mt-2 text-sm text-slate-600">Your total and delivery date are confirmed by the checkout service.</p>
                {pendingTotal != null && (
                  <p className="mt-4 flex justify-between font-semibold">
                    <span>Total</span><span>{formatRupees(pendingTotal)}</span>
                  </p>
                )}
                {pendingDeliveryDate && <p className="mt-2 text-sm text-slate-500">Delivery: {pendingDeliveryDate}</p>}
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => { setError(""); setNotice(""); setStep("details"); }}
                    disabled={submitting}
                    className="min-h-12 rounded-lg border border-slate-300 px-3 font-semibold disabled:opacity-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => void openPayment()}
                    disabled={submitting}
                    className="min-h-12 rounded-lg bg-[#1B324D] px-3 font-semibold text-white disabled:opacity-50"
                  >
                    {submitting ? "Preparing…" : "Pay securely"}
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {(error || notice) && step !== "pay" && (
          <div className="mt-4 space-y-2" aria-live="polite">
            {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
            {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
          </div>
        )}
        {error && step === "pay" && !pendingVerification && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>
        )}
      </div>
      {step === "products" && catalog && (
        <aside className="fixed inset-x-0 bottom-0 z-20 rounded-t-2xl border-t border-[#dce6df] bg-white/95 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_28px_rgba(24,59,67,0.12)] backdrop-blur-md">
          {cuttingMethodError && (
            <p role="alert" className="mx-auto mb-2 w-full max-w-5xl px-3 text-sm font-medium text-rose-700 sm:px-6">
              {cuttingMethodError}
            </p>
          )}
          <div className="mx-auto flex w-full max-w-5xl items-center gap-4 px-3 sm:px-6">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-black">Cart total</p>
              <p className="truncate text-xl font-semibold tabular-nums text-black">{formatRupees(subtotal)}</p>
              {catalog.deliveryDate && (
                <>
                  <p className="text-xs leading-tight text-black">Delivery {catalog.deliveryDate}</p>
                  <p className="text-xs leading-tight text-black">
                    {catalog.deliveryWindow === "next_morning" ? "9:00–10:00 AM" : "Within 1 hour"}
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={continueToDetails}
              disabled={selectedProducts.length === 0}
              className="min-h-12 shrink-0 rounded-xl bg-[#1B324D] px-5 text-base font-semibold text-white transition-colors hover:bg-[#294666] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Continue
              <span className="ml-2" aria-hidden="true">→</span>
            </button>
          </div>
        </aside>
      )}
      {step === "details" && !isAreaPickerOpen && (
        <aside className="fixed inset-x-0 bottom-0 z-20 border-t border-[#dce6df] bg-white/95 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_28px_rgba(24,59,67,0.12)] backdrop-blur-md">
          <div className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-3 px-3 sm:px-6">
            <button
              type="button"
              onClick={() => { setError(""); setStep("products"); }}
              className="min-h-12 border border-slate-300 px-3 font-semibold"
            >
              Back
            </button>
            <button
              type="submit"
              form="quick-order-details-form"
              disabled={submitting || !selectedArea || missingCuttingProduct != null}
              className="min-h-12 bg-[#1B324D] px-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Preparing…" : "Continue to pay"}
            </button>
          </div>
        </aside>
      )}
    </main>
  );
}

export default QuickOrder;
