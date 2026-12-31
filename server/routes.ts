import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { api } from "@shared/routes";
import { z } from "zod";
import { normalizePreorderMode } from "../shared/productVisibility";
import { normalizePreorderAvailability } from "../shared/preorderAvailability";
import { validatePreorderOrderInput } from "../shared/preorderOrderValidation";
import {
  isValidCuttingMethodSelection,
  normalizeCuttingMethods,
} from "../shared/cuttingMethods";
import passport from "passport";
import { setupAuth } from "./auth";
import {
  connectOrdersDb,
  generateOrderId,
  getOrderModel,
  getPendingCheckoutModel,
  getPhonePePendingCheckoutModel,
} from "./ordersDb";
import { setImage, getImage, deleteImage } from "./imageStore";
import { buildCustomerVoiceNoteOrderQuery } from "./customerOrderQuery";
import { TEMPORARY_GUEST_CHECKOUT_ENABLED } from "../shared/temporaryGuestCheckout";
import {
  getOrderVoiceNote,
  markOrderVoiceNoteAttached,
  normalizeVoiceNoteMimeType,
  saveOrderVoiceNote,
} from "./orderVoiceNoteStore";
import { ORDER_VOICE_NOTE_MAX_BYTES } from "../shared/orderVoiceNotes";
import { insertCarouselSlideSchema, insertCategorySchema, insertSectionSchema, insertComboSchema, insertCustomerAddressSchema, updateCustomerAddressSchema, updateCustomerSchema, insertInventoryBatchSchema } from "@shared/schema";
import { getValidAddressCoordinates } from "@shared/addressCoordinates";
import {
  addDaysToDateKey,
  applyAutomaticNextDayDelivery,
  getIndiaDateKey,
  getIndiaMinutesSinceMidnight,
} from "@shared/nextDayDelivery";
import { SuperHubModel, SubHubModel, OtpModel } from "./adminDb";
import { getHubModels } from "./hubConnections";
import { CustomerDbModel } from "./customerDb";
import { computeExpiryDate, computeRemainingTime } from "./inventorySync";
import {
  getCheckoutAvailableQuantity,
  findCheckoutStockIssues,
  type CheckoutStockLine,
} from "./checkoutStock";
import {
  getCatalogProductPrice,
  getDailyPriceRange,
  getMarketMovement,
  getYesterdayAndTodayHistory,
} from "./marketPricing";
import { getBulkOptionId } from "../shared/bulkOptionIdentity";
import { resolveOrderItemOptionDetails } from "./productOptionDetails";
import { validateOrderCuttingMethods } from "./cuttingMethodValidation";
import { getBulkPortionPreorderPrice, getWholeFishPreorderPrice } from "./preorderPricing";
import { resolveOfferBulkOrderItems } from "./offerBulk";
import Razorpay from "razorpay";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { getPhonePeClient } from "./phonepe";
import { sendMetaWhatsAppOtp, sendMetaWhatsAppTemplate } from "./metaWhatsApp";
import { allowOtpAttempt } from "./otpRateLimit";
import { OTP_DIGIT_COUNT } from "@shared/otp";
import {
  AddOnApiError,
  getAddOnProducts,
  validateAddOnSelections,
} from "./addOnProducts";
import { toOrderAddOnSnapshots } from "./orderAddOnSnapshots";
import {
  findCityAreaOption,
  getCityAreaDeliveryCharge,
  normalizeCityAreaName,
  priceItemsForCityArea,
  sumPricedItems,
  type CityAreaOption,
} from "@shared/cityAreaPricing";
import {
  buildFailedRazorpayPaymentState,
  buildSuccessfulRazorpayPaymentState,
  isFtwStorefrontOrder,
  isRazorpayHeartbeatStale,
  isRazorpayOrderPaymentComplete,
  isSuccessfulRazorpayStatus,
  shouldValidatePrePaymentGuards,
} from "./razorpayPayment";
import {
  canCompletePendingPayment,
  createPaymentAttemptFingerprint,
  createFailedPaymentCleanupAt,
  createPendingPaymentExpiry,
  evaluatePaymentAttemptReuse,
  isDefinitiveProviderFailure,
  isValidClientAttemptId,
} from "./paymentLifecycle";
import { cleanupExpiredPaymentRecords } from "./paymentExpiryCleanup";
import {
  buildQuickOrderVariantOrderFields,
  buildQuickOrderOptionKey,
  parseQuickOrderOptionKey,
  quickOrderCheckoutRequestSchema,
  quickOrderPaymentVerificationSchema,
  verifyQuickOrderRazorpaySignature,
} from "./quickOrder";

declare module "express-session" {
  interface SessionData {
    customerPhone?: string;
  }
}

const OTP_TTL_MS = 5 * 60 * 1000;
const RAZORPAY_HEARTBEAT_STALE_MS = 2 * 60 * 1000;
const RAZORPAY_HEARTBEAT_RECHECK_MS = 30 * 1000;
const RAZORPAY_HEARTBEAT_WATCHDOG_INTERVAL_MS = 15 * 1000;

function hashRazorpayCancelToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function isRazorpayCancelTokenValid(token: unknown, storedHash: unknown): boolean {
  if (typeof token !== "string" || typeof storedHash !== "string") return false;
  if (!/^[a-f0-9]{64}$/i.test(token) || !/^[a-f0-9]{64}$/i.test(storedHash)) return false;
  const suppliedHash = Buffer.from(hashRazorpayCancelToken(token), "hex");
  const expectedHash = Buffer.from(storedHash, "hex");
  return suppliedHash.length === expectedHash.length && timingSafeEqual(suppliedHash, expectedHash);
}

async function validateCuttingMethodsForHub(hub: any, items: any[]): Promise<string | null> {
  const invalidSelectedProductId = items.some((item) =>
    (Array.isArray(item.cuttingMethods) && item.cuttingMethods.length > 0 &&
      !/^[a-f\d]{24}$/i.test(String(item.productId ?? ""))) ||
    (Array.isArray(item.comboIncludes) && item.comboIncludes.some((include: any) =>
      Array.isArray(include.cuttingMethods) &&
      include.cuttingMethods.length > 0 &&
      !/^[a-f\d]{24}$/i.test(String(include.productId ?? "")),
    )),
  );
  if (invalidSelectedProductId) {
    return "We couldn’t verify the cutting choices for one of your items. Please update your cart.";
  }
  const comboIds = [...new Set(items
    .filter((item) => Array.isArray(item.comboIncludes))
    .map((item) => String(item.productId ?? ""))
    .filter((id) => /^[a-f\d]{24}$/i.test(id)))];
  const combos = comboIds.length
    ? await hub.Combo.find({ _id: { $in: comboIds } })
      .select("_id includes.productId includes.label")
      .lean() as any[]
    : [];
  const combosById = new Map(combos.map((combo) => [String(combo._id), combo]));
  const canonicalItems = items.map((item) => {
    if (!Array.isArray(item.comboIncludes)) return item;
    const combo = combosById.get(String(item.productId));
    if (!combo) return { ...item, comboIncludes: undefined };
    return {
      ...item,
      comboIncludes: (combo.includes ?? []).map((include: any, index: number) => {
        const productId = String(include.productId);
        const submittedInclude = item.comboIncludes[index];
        return {
          productId,
          label: include.label ?? submittedInclude?.label ?? item.name,
          cuttingMethods: String(submittedInclude?.productId) === productId
            ? submittedInclude?.cuttingMethods
            : [],
        };
      }),
    };
  });
  const productIds = [...new Set(canonicalItems.flatMap((item) => [
    String(item.productId ?? ""),
    ...(Array.isArray(item.comboIncludes)
      ? item.comboIncludes.map((include: any) => String(include.productId ?? ""))
      : []),
  ]).filter((id) => /^[a-f\d]{24}$/i.test(id)))];
  if (productIds.length === 0) return null;

  const products = await hub.Product.find({ _id: { $in: productIds } })
    .select("_id name cuttingMethods")
    .lean() as any[];
  return validateOrderCuttingMethods(canonicalItems, products);
}

async function resolveOrderItemDetailsForHub(hub: any, items: any[], isPreorder = false) {
  const ids = [...new Set(items
    .map((item) => String(item.productId ?? "").trim())
    .filter((id) => /^[a-f\d]{24}$/i.test(id)))];
  const [products, combos] = ids.length
    ? await Promise.all([
        hub.Product.find({ _id: { $in: ids } })
          .select("_id name fishInventoryMode wholeFishInventory pieces serves batches bulkPortionOptions bulkPortionWeightsKg")
          .lean() as Promise<any[]>,
        hub.Combo.find({ _id: { $in: ids } }).select("_id serves includes.productId includes.label includes.quantity").lean() as Promise<any[]>,
      ])
    : [[], []];
  return resolveOrderItemOptionDetails(items, products, combos, { isPreorder });
}

function parseTimeslotStartMinutes(timeslot: any): number | null {
  const source = String(timeslot.startTime ?? timeslot.label ?? "").trim();
  const match = source.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const period = match[3]?.toUpperCase();
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute > 59) return null;
  if (period === "AM" && hour === 12) hour = 0;
  if (period === "PM" && hour !== 12) hour += 12;
  if (hour > 23) return null;
  return hour * 60 + minute;
}

async function validateTimeslotBeforeCheckout(params: {
  hubDbName?: string | null;
  timeslotId?: string | null;
  deliveryDate?: string | null;
  scheduleType?: string | null;
}): Promise<string | null> {
  if (!params.hubDbName || !params.timeslotId || params.scheduleType === "instant") return null;

  const hub = await getHubModels(params.hubDbName);
  const timeslot = await hub.Timeslot.findById(params.timeslotId).lean() as any;
  if (!timeslot || timeslot.isActive === false) {
    return "This delivery time slot is no longer available.";
  }

  const dateKey = params.deliveryDate ?? getIndiaDateKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "Please choose a valid delivery date.";
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) {
    return "Please choose a valid delivery date.";
  }
  if (dateKey < getIndiaDateKey()) return "Delivery date cannot be in the past.";

  const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const dayConfig = (timeslot.activeDays ?? []).find(
    (entry: any) => String(entry.day).toLowerCase() === dayNames[date.getUTCDay()],
  );
  if (dayConfig?.status === "off") {
    return "This time slot is disabled for the selected date.";
  }

  // The browser removes today's slots 30 minutes before their start time.
  // Repeat that check here so stale tabs cannot submit an old selection.
  if (dateKey === getIndiaDateKey()) {
    const startMinutes = parseTimeslotStartMinutes(timeslot);
    if (startMinutes !== null && getIndiaMinutesSinceMidnight() >= startMinutes - 30) {
      return "This delivery time slot has closed for today. Please choose another slot.";
    }
  }

  const todayKey = getIndiaDateKey();
  const tomorrowDate = new Date(`${todayKey}T00:00:00Z`);
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
  const tomorrowKey = tomorrowDate.toISOString().slice(0, 10);
  if (timeslot.orderLimit > 0 && dateKey === todayKey &&
      (timeslot.todaysOrderCount ?? 0) >= timeslot.orderLimit) {
    return "This time slot is full for today.";
  }
  if (timeslot.orderLimit > 0 && dateKey === tomorrowKey &&
      (timeslot.nextDayOrderCount ?? 0) >= timeslot.orderLimit) {
    return "This time slot is full for the selected date.";
  }

  return null;
}

async function validateStorefrontOrderMode(hub: any, input: any): Promise<string | null> {
  const items = Array.isArray(input.items) ? input.items : [];
  if (input.orderType === "preorder" && !input.hubDbName) {
    return "Please select a delivery hub for this preorder.";
  }
  const productIds = [...new Set(
    items
      .map((item: any) => String(item.productId ?? "").trim())
      .filter((id: string) => /^[a-f\d]{24}$/i.test(id)),
  )];
  const [products, combos] = productIds.length
    ? await Promise.all([
      hub.Product.find({ _id: { $in: productIds } })
        .select("_id name preorderMode preOrderMode preorderAvailability isArchived status")
        .lean() as Promise<any[]>,
      hub.Combo.find({ _id: { $in: productIds } })
        .select("_id name isActive includes.productId")
        .lean() as Promise<any[]>,
    ])
    : [[], []];

  if (input.orderType === "preorder") {
    const comboIds = new Set(combos.map((combo) => String(combo._id)));
    const comboProductIds = combos
      .filter((combo) => (input.items ?? []).some((item: any) => String(item.productId) === String(combo._id)))
      .flatMap((combo) => (combo.includes ?? []).map((item: any) => String(item.productId)))
      .filter((id: string) => /^[a-f\d]{24}$/i.test(id));
    const missingIncludedIds = comboProductIds.filter((id) => !productIds.includes(id));
    if (missingIncludedIds.length) {
      const includedProducts = await hub.Product.find({ _id: { $in: missingIncludedIds } })
        .select("_id name preorderAvailability isArchived")
        .lean() as any[];
      products.push(...includedProducts);
    }
    const preorderCombos = combos.filter((combo) => comboIds.has(String(combo._id)));
    const directError = validatePreorderOrderInput(input, products, getIndiaDateKey(), preorderCombos);
    if (directError) return directError;
  } else {
    const directError = validatePreorderOrderInput(input, products, getIndiaDateKey());
    if (directError) return directError;
  }

  const allPreorderIncludedIds = [...new Set(
    combos.flatMap((combo) => (combo.includes ?? []).map((item: any) => String(item.productId)))
      .filter((id: string) => /^[a-f\d]{24}$/i.test(id)),
  )];
  const extraProducts = allPreorderIncludedIds.length
    ? await hub.Product.find({ _id: { $in: allPreorderIncludedIds } })
      .select("_id name preorderMode preOrderMode")
      .lean() as any[]
    : [];
  const allProducts = [...products, ...extraProducts];

  if (input.orderType !== "preorder") {
    const productsById = new Map(allProducts.map((product) => [String(product._id), product]));
    for (const combo of combos) {
      const preorderOnlyItem = (combo.includes ?? [])
        .map((item: any) => productsById.get(String(item.productId)))
        .find((product: any) =>
          product && normalizePreorderMode(product.preorderMode ?? product.preOrderMode) === "preorder_only",
        );
      if (preorderOnlyItem) {
        return `"${combo.name}" includes preorder-only product "${preorderOnlyItem.name}".`;
      }
    }
  }
  return null;
}

// ── Admark WhatsApp helper ────────────────────────────────────────────────
const ADMARK_API_URL = "https://verifiedwhatsapp.admarksolution.com/api/send/bytemplate";

async function sendWhatsApp(templateName: string, phone: string, csvVariables: string[]) {
  const apiKey = process.env.ADMARK_API_KEY;
  const phoneNumberId = process.env.ADMARK_PHONE_NUMBER_ID;
  if (!apiKey || !phoneNumberId) {
    console.warn("[WhatsApp] ADMARK_API_KEY or ADMARK_PHONE_NUMBER_ID not set — skipping");
    return;
  }
  const destination = `91${phone}`;
  try {
    const params = new URLSearchParams({
      "api-key": apiKey,
      templateName,
      phoneNumber: destination,
      phoneNumberId,
      csvVariables: csvVariables.join(","),
    });
    const res = await fetch(`${ADMARK_API_URL}?${params.toString()}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    const text = await res.text();
    if (!res.ok) console.error(`[WhatsApp] ${templateName} failed ${res.status}:`, text);
    else console.log(`[WhatsApp] ${templateName} → ${destination}`);
  } catch (err) {
    console.error(`[WhatsApp] ${templateName} error:`, err);
  }
}

function notifyQuickOrderDispatch(order: any) {
  const accessToken = process.env.META_WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.META_WHATSAPP_PHONE_NUMBER_ID?.trim();
  const phoneDigits = String(order?.phone ?? "").replace(/\D/g, "").slice(-10);
  const orderNumber = String(order?.orderId ?? "").trim();
  const total = Number(order?.total);

  if (!accessToken || !phoneNumberId || !/^[6-9]\d{9}$/.test(phoneDigits) || !orderNumber) {
    console.warn("[Quick Order WhatsApp] Dispatch update skipped because its recipient or provider configuration is unavailable.");
    return;
  }

  void sendMetaWhatsAppTemplate({
    accessToken,
    phoneNumberId,
    recipientPhone: `91${phoneDigits}`,
    templateName: "order_out_for_delivery",
    languageCode: "en_US",
    bodyParameters: [
      String(order.customerName ?? "Customer"),
      orderNumber,
      Number.isFinite(total) ? total.toFixed(2) : "0.00",
    ],
    apiVersion: process.env.META_GRAPH_API_VERSION?.trim() || "v26.0",
  }).then((result) => {
    if (!result.ok) {
      console.warn(
        `[Quick Order WhatsApp] Out-for-delivery template failed with HTTP ${result.status}` +
        `${result.errorCode ? `, Meta code ${result.errorCode}` : ""}.`,
      );
    }
  }).catch(() => {
    console.error("[Quick Order WhatsApp] Out-for-delivery notification request failed.");
  });
}

// ── Coupon lifecycle helpers ──────────────────────────────────────────────
// These helpers keep activeCoupons and usedCoupons in sync with order lifecycle.

async function addActiveCoupon(
  phone: string,
  couponId: string,
  couponCode: string,
  couponTitle: string,
  subHubId: string,
  orderId: string
) {
  const result = await CustomerDbModel.updateOne(
    { phone, "activeCoupons.couponId": couponId },
    {
      $inc: { "activeCoupons.$.usedCount": 1 },
      $addToSet: { "activeCoupons.$.orderIds": orderId },
    }
  );
  if (result.matchedCount === 0) {
    await CustomerDbModel.updateOne(
      { phone },
      {
        $push: {
          activeCoupons: {
            couponId,
            couponCode,
            couponTitle,
            subHubId,
            usedCount: 1,
            orderIds: [orderId],
            appliedAt: new Date(),
          },
        },
      }
    );
  }
}

async function removeActiveCoupon(phone: string, couponId: string, orderId: string) {
  await CustomerDbModel.updateOne(
    { phone, "activeCoupons.couponId": couponId },
    { $inc: { "activeCoupons.$.usedCount": -1 } }
  );
  await (CustomerDbModel as any).updateOne(
    { phone },
    { $pull: { "activeCoupons.$[elem].orderIds": orderId } },
    { arrayFilters: [{ "elem.couponId": couponId }] }
  );
  await CustomerDbModel.updateOne(
    { phone },
    { $pull: { activeCoupons: { couponId, usedCount: { $lte: 0 } } } }
  );
}

async function addDeliveredCoupon(
  phone: string,
  couponId: string,
  couponCode: string,
  couponTitle: string,
  subHubId: string,
  orderId: string
) {
  await CustomerDbModel.updateOne(
    { phone },
    {
      $push: {
        usedCoupons: {
          couponId,
          couponCode,
          couponTitle,
          orderId,
          subHubId,
          usedAt: new Date(),
        },
      },
    }
  );
}

async function removeDeliveredCoupon(phone: string, couponId: string, orderId: string) {
  await CustomerDbModel.updateOne(
    { phone },
    { $pull: { usedCoupons: { couponId, orderId } } }
  );
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  await connectOrdersDb();
  setupAuth(app);

  const requireAuth = (req: any, res: any, next: any) => {
    if (req.isAuthenticated()) {
      return next();
    }
    res.status(401).json({ message: "Unauthorized" });
  };
  // Auth routes
  app.post(api.auth.login.path, passport.authenticate("local"), (req, res) => {
    const user = req.user as any;
    const { password, ...userWithoutPassword } = user;
    res.json(userWithoutPassword);
  });

  app.post(api.auth.logout.path, (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      res.json({ message: "Logged out successfully" });
    });
  });

  app.get(api.auth.me.path, (req, res) => {
    if (req.isAuthenticated()) {
      const user = req.user as any;
      const { password, ...userWithoutPassword } = user;
      res.json(userWithoutPassword);
    } else {
      res.status(401).json({ message: "Unauthorized" });
    }
  });

  // ── Hub discovery routes ────────────────────────────────────────────────
  app.get("/api/hubs/super", async (_req, res) => {
    try {
      const hubs = await SuperHubModel.find({ status: "Active" }).lean();
      res.json(hubs.map((h: any) => ({
        id: h._id.toString(),
        name: h.name,
        location: h.location ?? null,
        imageUrl: h.imageUrl ?? null,
      })));
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch super hubs" });
    }
  });

  app.get("/api/hubs/sub", async (req, res) => {
    try {
      const { superHubId } = req.query;
      const filter: any = { status: "Active" };
      if (superHubId) filter.superHubId = superHubId;
      const hubs = await SubHubModel.find(filter).lean();
      const response = await Promise.all(hubs.map(async (h: any) => {
        let pincodes = h.pincodes ?? [];
        // Imported hubs may store pincode delay/charge records in the hub DB
        // rather than the admin SubHub document. Prefer the admin config, but
        // transparently use the hub-local collection when it is empty.
        if (pincodes.length === 0 && h.dbName) {
          try {
            const hub = await getHubModels(h.dbName);
            pincodes = await hub.Pincode.find({ isActive: { $ne: false } }).lean();
          } catch (err) {
            console.warn(`[hubs/sub] Could not read legacy pincodes for ${h.dbName}:`, err);
          }
        }
        return ({
        id: h._id.toString(),
        superHubId: h.superHubId?.toString() ?? null,
        name: h.name,
        location: h.location ?? null,
        imageUrl: h.imageUrl ?? null,
        dbName: h.dbName,
        pincodes: pincodes.map((p: any) =>
          typeof p === "string"
            ? { pincode: p, charge: 0, timeDelay: 0 }
            : { pincode: p.pincode, charge: p.charge ?? 0, timeDelay: p.timeDelay ?? 0 }
        ),
      });
      }));
      res.json(response);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch sub hubs" });
    }
  });

  app.get("/api/hubs/sub/:id/city-areas", async (req, res) => {
    try {
      if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
        return res.status(400).json({ message: "Choose a valid delivery hub." });
      }
      const subHub = await SubHubModel.findOne({
        _id: req.params.id,
        status: "Active",
      }).select("_id dbName").lean() as any;
      if (!subHub?.dbName) {
        return res.status(404).json({ message: "This delivery hub is unavailable." });
      }
      const hub = await getHubModels(subHub.dbName);
      const docs = await hub.CityArea.find({ isActive: { $ne: false } })
        .select("_id name charge isActive")
        .lean() as any[];
      const options: CityAreaOption[] = docs
        .filter((doc) => typeof doc.name === "string" && doc.name.trim())
        .map((doc) => ({
          id: String(doc._id),
          name: String(doc.name).trim(),
          charge: Number(doc.charge),
        }))
        .filter((option) => Number.isFinite(option.charge) && option.charge >= 0);
      return res.json({ subHubId: String(subHub._id), options });
    } catch (err) {
      console.error("[city areas] Failed to load active delivery areas.");
      return res.status(503).json({ message: "Delivery areas could not be loaded. Please try again." });
    }
  });

  // Helper: get hub models for the dbName in the X-Hub-DB header
  const getReqHubModels = async (req: any) => {
    const dbName = req.headers["x-hub-db"] as string | undefined;
    if (dbName) return getHubModels(dbName);
    return null;
  };

  const getCheckoutHubModels = async (dbName: unknown) => {
    if (typeof dbName !== "string" || !dbName.trim()) return null;
    const configuredHub = await SubHubModel.exists({ dbName });
    if (!configuredHub) return null;
    return getHubModels(dbName);
  };

  const validateOrderAddOns = async (hubDbName: unknown, items: any[]) => {
    if (!items.some((item) => Array.isArray(item?.addOns) && item.addOns.length > 0)) {
      return items;
    }
    if (typeof hubDbName !== "string" || !hubDbName.trim()) {
      throw Object.assign(
        new AddOnApiError("Choose a valid delivery hub to verify the selected add-ons.", 400),
        { statusCode: 400 },
      );
    }
    const subHub = await SubHubModel.findOne({
      dbName: hubDbName,
      status: "Active",
    }).select("_id").lean() as any;
    if (!subHub?._id) {
      throw Object.assign(
        new AddOnApiError("Choose a valid delivery hub to verify the selected add-ons.", 400),
        { statusCode: 400 },
      );
    }
    return validateAddOnSelections(String(subHub._id), items);
  };

  app.get("/api/checkout/add-on-products", async (req, res) => {
    const subHubId = String(req.query.subHubId ?? "").trim();
    const mainProductIds = String(req.query.mainProductIds ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (
      !/^[a-f\d]{24}$/i.test(subHubId) ||
      mainProductIds.length === 0 ||
      mainProductIds.length > 50 ||
      mainProductIds.some((id) => !/^[a-f\d]{24}$/i.test(id))
    ) {
      return res.status(400).json({ message: "Choose valid cart products and a delivery hub." });
    }
    try {
      const activeSubHub = await SubHubModel.exists({
        _id: subHubId,
        status: "Active",
      });
      if (!activeSubHub) {
        return res.status(404).json({ message: "This delivery hub is unavailable." });
      }
      const addOnProducts = await getAddOnProducts(subHubId, mainProductIds);
      return res.json({ subHubId, addOnProducts });
    } catch (error: any) {
      return res.status(error?.statusCode ?? 502).json({
        message: error?.message ?? "Add-ons could not be loaded. Please try again.",
      });
    }
  });

  const getCityAreaOptions = async (hub: any): Promise<CityAreaOption[]> => {
    const docs = await hub.CityArea.find({ isActive: { $ne: false } })
      .select("_id name charge isActive")
      .lean() as any[];
    return docs
      .filter((doc) => typeof doc.name === "string" && doc.name.trim())
      .map((doc) => ({
        id: String(doc._id),
        name: String(doc.name).trim(),
        charge: Number(doc.charge),
      }))
      .filter((option) => Number.isFinite(option.charge) && option.charge >= 0);
  };

  const prepareOfferBulkItems = async (hub: any, rawItems: unknown): Promise<any[]> => {
    if (!Array.isArray(rawItems)) {
      throw Object.assign(new Error("Invalid checkout items."), { statusCode: 400 });
    }
    const hasOfferMetadata = (item: any) =>
      item && typeof item === "object" && [
        "offerId",
        "offerName",
        "offerSectionId",
        "offerSectionTitle",
        "offerCatalogPrice",
        "offerEffectivePrice",
        "offerIsFree",
        "offerWeightOptionId",
        "offerWeightOption",
        "offerCuttingOptionId",
        "offerCuttingOption",
      ].some((field) => item[field] !== undefined && item[field] !== null);
    const offerLines = rawItems.filter(hasOfferMetadata) as any[];
    if (offerLines.some((item) => item.offerId == null || item.offerSectionId == null)) {
      throw Object.assign(
        new Error("Offer pricing is missing its offer reference. Please refresh the cart."),
        { statusCode: 400 },
      );
    }
    if (offerLines.length === 0) return rawItems as any[];

    const offerIds = [...new Set(offerLines.map((item) => String(item.offerId).trim()))];
    const sectionIds = [...new Set(offerLines.map((item) => String(item.offerSectionId).trim()))];
    const productIds = [...new Set(offerLines.map((item) => String(item.productId ?? "").trim()))];
    if (
      offerIds.some((id) => !/^[a-f\d]{24}$/i.test(id)) ||
      sectionIds.some((id) => !/^[a-f\d]{24}$/i.test(id)) ||
      productIds.some((id) => !/^[a-f\d]{24}$/i.test(id))
    ) {
      throw Object.assign(new Error("An Offer|Bulk item has an invalid menu reference."), { statusCode: 400 });
    }
    const [sections, offers, products] = await Promise.all([
      hub.Section.find({ _id: { $in: sectionIds }, type: "offer_bulk", isActive: true })
        .select("_id title type isActive")
        .lean() as Promise<any[]>,
      hub.BulkOffer.find({ _id: { $in: offerIds }, isActive: true })
        .select("_id name sectionId isActive items")
        .lean() as Promise<any[]>,
      hub.Product.find({ _id: { $in: productIds } })
        .select("_id name price fishPricePerKg fishInventoryMode wholeFishInventory isArchived")
        .lean() as Promise<any[]>,
    ]);
    const result = resolveOfferBulkOrderItems(rawItems as any[], sections, offers, products);
    if (result.error || !result.items) {
      throw Object.assign(new Error(result.error ?? "Could not verify Offer|Bulk items."), { statusCode: 400 });
    }
    return result.items;
  };

  const priceDeliveryOrderForCityArea = async (payload: any, hub: any) => {
    const activeSubHub = await SubHubModel.exists({
      dbName: payload.hubDbName,
      status: "Active",
    });
    if (!activeSubHub) {
      throw Object.assign(new Error("Choose a valid active delivery hub."), { statusCode: 400 });
    }
    const address = payload.deliveryAddressDetail ?? {};
    if (!/^\d{6}$/.test(String(address.pincode ?? ""))) {
      throw Object.assign(
        new Error("Enter a valid 6-digit pincode for the delivery address."),
        { statusCode: 400, code: "PINCODE_REQUIRED" },
      );
    }
    const requestedArea = [
      payload.cityArea,
      address.cityArea,
      address.area,
      address.city,
      payload.deliveryArea,
    ].find((value) => normalizeCityAreaName(value));
    const cityArea = findCityAreaOption(await getCityAreaOptions(hub), requestedArea);
    if (!cityArea) {
      throw Object.assign(
        new Error("Select an active delivery Area/City before checkout."),
        { statusCode: 400, code: "CITY_AREA_REQUIRED" },
      );
    }

    const ids = [...new Set((payload.items ?? [])
      .map((item: any) => String(item.productId ?? "").trim())
      .filter((id: string) => /^[a-f\d]{24}$/i.test(id)))];
    if (!ids.length) {
      throw Object.assign(new Error("Could not verify the delivery prices. Please review your cart."), { statusCode: 400 });
    }
    const [products, combos] = await Promise.all([
      hub.Product.find({ _id: { $in: ids } }).lean() as Promise<any[]>,
      hub.Combo.find({ _id: { $in: ids } }).lean() as Promise<any[]>,
    ]);
    const productsById = new Map(products.map((product) => [String(product._id), product]));
    const combosById = new Map(combos.map((combo) => [String(combo._id), combo]));

    const preparedItems = await prepareOfferBulkItems(hub, payload.items ?? []);
    const itemsWithBasePrice = preparedItems.map((item: any) => {
      const id = String(item.productId ?? "").trim();
      const product = productsById.get(id);
      const combo = combosById.get(id);
      if (product) {
        if (product.isArchived || (product.status === "unavailable" && payload.orderType !== "preorder")) {
          throw Object.assign(new Error(`"${product.name}" is no longer available.`), { statusCode: 400 });
        }
        const weighted = item.weightKgPerUnit != null || Boolean(item.fishBatchId);
        const fishMode = ["whole_fish", "bulk_portions"].includes(
          String(product.fishInventoryMode ?? "").toLowerCase(),
        ) || product.wholeFishInventory === true;
        const catalogPrice = fishMode
          ? Number(product.fishPricePerKg ?? product.price)
          : Number(product.price);
        const basePrice = item.offerId != null
          ? Number(item.basePrice ?? item.price)
          : weighted ? Number(item.basePrice ?? item.price) : catalogPrice;
        if (!Number.isFinite(basePrice) || basePrice < 0) {
          throw Object.assign(new Error(`Could not verify the price for "${product.name}".`), { statusCode: 400 });
        }
        return { ...item, basePrice, name: String(product.name) };
      }
      if (combo && combo.isActive !== false) {
        const basePrice = Number(combo.discountedPrice);
        if (!Number.isFinite(basePrice) || basePrice < 0) {
          throw Object.assign(new Error(`Could not verify the price for "${combo.name}".`), { statusCode: 400 });
        }
        return { ...item, basePrice, name: String(combo.name) };
      }
      throw Object.assign(new Error("One or more checkout items are no longer available."), { statusCode: 400 });
    });

    const pricedItems = priceItemsForCityArea(itemsWithBasePrice, cityArea);
    const deliveryCharge = getCityAreaDeliveryCharge(cityArea);
    for (let index = 0; index < pricedItems.length; index += 1) {
      const clientItem = payload.items[index];
      const expectedItem = pricedItems[index];
      const clientPrice = Number(clientItem.price);
      if (
        !Number.isFinite(clientPrice) ||
        Math.abs(clientPrice - expectedItem.price) > 0.01 ||
        (clientItem.cityAreaCharge != null && Number(clientItem.cityAreaCharge) !== 0) ||
        (clientItem.cityArea != null && normalizeCityAreaName(clientItem.cityArea) !== normalizeCityAreaName(cityArea.name))
      ) {
        throw Object.assign(
          new Error("Item pricing or delivery fees changed. Refresh the cart and review the updated total before checkout."),
          { statusCode: 409, code: "CITY_AREA_PRICE_CHANGED" },
        );
      }
    }
    if (payload.deliveryCharge != null && Number(payload.deliveryCharge) !== deliveryCharge) {
      throw Object.assign(
        new Error("The delivery fee changed. Refresh the cart and review the updated total before checkout."),
        { statusCode: 409, code: "CITY_AREA_PRICE_CHANGED" },
      );
    }

    return {
      ...payload,
      cityArea: cityArea.name,
      cityAreaCharge: 0,
      deliveryArea: cityArea.name,
      deliveryAddressDetail: {
        ...address,
        cityArea: cityArea.name,
        city: cityArea.name,
        area: address.area || cityArea.name,
      },
      items: pricedItems,
      subtotal: sumPricedItems(pricedItems),
      deliveryCharge,
    };
  };

  const calculateCouponDiscount = async (
    payload: any,
    hub: any,
    subtotal: number,
    customerPhone?: string | null,
  ) => {
    const code = String(payload.couponCode ?? "").trim().toUpperCase();
    if (!code) return { code: null, discount: 0 };
    const coupon = await hub.Coupon.findOne({ code, isActive: true }).lean() as any;
    if (!coupon) {
      throw Object.assign(new Error("The applied coupon is no longer valid."), { statusCode: 400 });
    }
    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      throw Object.assign(new Error("The applied coupon has expired."), { statusCode: 400 });
    }
    if (Number(coupon.minOrderAmount ?? 0) > subtotal) {
      throw Object.assign(new Error(`Minimum order of ₹${coupon.minOrderAmount} is required for this coupon.`), { statusCode: 400 });
    }
    if (!customerPhone && (coupon.isFirstTimeOnly || code === "WELCOME100")) {
      throw Object.assign(new Error("This coupon requires a verified customer account."), { statusCode: 400 });
    }
    if (customerPhone) {
      const customer = await CustomerDbModel.findOne(
        { phone: customerPhone },
        { activeCoupons: 1, usedCoupons: 1 },
      ).lean() as any;
      const couponId = String(coupon._id);
      const activeEntry = (customer?.activeCoupons ?? []).find(
        (entry: any) => String(entry.couponId) === couponId,
      );
      const activeCount = activeEntry
        ? (activeEntry.usedCount != null ? Number(activeEntry.usedCount) : 1)
        : 0;
      const historicalCount = (customer?.usedCoupons ?? []).filter(
        (entry: any) => String(entry.couponId) === couponId,
      ).length;
      const limit = coupon.isFirstTimeOnly || code === "WELCOME100"
        ? 1
        : Number(coupon.maxUsage ?? 0) > 0
          ? Number(coupon.maxUsage)
          : null;
      if (limit !== null && activeCount + historicalCount >= limit) {
        throw Object.assign(new Error("This coupon has reached its usage limit."), { statusCode: 400 });
      }
    }
    const discount = coupon.type === "flat"
      ? Math.min(Number(coupon.discountValue), subtotal)
      : Math.round((subtotal * Number(coupon.discountValue)) / 100);
    return { code, discount };
  };

  const getInstantSlotCharge = async (payload: any, hub: any): Promise<number> => {
    if (!payload.timeslotId) return 0;
    const timeslot = await hub.Timeslot.findById(payload.timeslotId).lean() as any;
    return timeslot?.isInstant ? Number(timeslot.extraCharge ?? 0) : 0;
  };

  const validateCheckoutStock = async (hub: any, rawItems: unknown, skipAvailability = false) => {
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 100) {
      throw new Error("Invalid checkout items");
    }

    const normalizedItems = (rawItems as any[]).map((rawItem) => {
      const quantity = Number(rawItem?.quantity);
      const productId = String(rawItem?.productId ?? "").trim();
      if (!productId || !Number.isInteger(quantity) || quantity <= 0) {
        throw new Error("Invalid checkout item");
      }
      const stockPerUnit = rawItem?.weightKgPerUnit == null
        ? 1
        : Number(rawItem.weightKgPerUnit);
      const minWeightKgPerUnit = rawItem?.weightMinKgPerUnit == null
        ? null
        : Number(rawItem.weightMinKgPerUnit);
      const maxWeightKgPerUnit = rawItem?.weightMaxKgPerUnit == null
        ? null
        : Number(rawItem.weightMaxKgPerUnit);
      const fishWeightKg = rawItem?.fishWeightKg == null
        ? null
        : Number(rawItem.fishWeightKg);
      if (!Number.isFinite(stockPerUnit) || stockPerUnit <= 0) {
        throw new Error("Invalid checkout item");
      }
      if (
        (minWeightKgPerUnit != null && (!Number.isFinite(minWeightKgPerUnit) || minWeightKgPerUnit <= 0)) ||
        (maxWeightKgPerUnit != null && (!Number.isFinite(maxWeightKgPerUnit) || maxWeightKgPerUnit <= 0)) ||
        (fishWeightKg != null && (!Number.isFinite(fishWeightKg) || fishWeightKg <= 0))
      ) {
        throw new Error("Invalid checkout item");
      }
      return {
        productId,
        quantity,
        stockPerUnit,
        hasWeightVariant: rawItem?.weightKgPerUnit != null,
        minWeightKgPerUnit,
        maxWeightKgPerUnit,
        bulkOptionId: rawItem?.bulkOptionId == null ? null : String(rawItem.bulkOptionId).trim(),
        fishBatchId: rawItem?.fishBatchId == null ? null : String(rawItem.fishBatchId).trim(),
        fishWeightKg,
        offerCatalogPrice: rawItem?.offerId != null
          ? rawItem?.offerCatalogPrice == null ? null : Number(rawItem.offerCatalogPrice)
          : null,
        price: rawItem?.offerId != null
          ? rawItem?.offerCatalogPrice == null ? null : Number(rawItem.offerCatalogPrice)
          : rawItem?.basePrice != null
          ? Number(rawItem.basePrice)
          : rawItem?.price == null
            ? null
            : Number(rawItem.price),
        name: rawItem?.name,
      };
    });
    const sourceIds = [...new Set(normalizedItems
      .map((item) => item.productId)
      .filter((id) => /^[a-f\d]{24}$/i.test(id)))];
    const [sourceProducts, sourceCombos] = sourceIds.length
      ? await Promise.all([
          hub.Product.find({ _id: { $in: sourceIds } }).lean() as Promise<any[]>,
          hub.Combo.find({ _id: { $in: sourceIds } }).lean() as Promise<any[]>,
        ])
      : [[], []];
    const sourceProductsById = new Map(
      sourceProducts.map((product: any) => [String(product._id), product]),
    );
    const sourceCombosById = new Map(sourceCombos.map((combo: any) => [String(combo._id), combo]));

    const selectedBatchRequests = new Map<string, {
      productId: string;
      batchId: string;
      name: string;
      requested: number;
      available: number;
    }>();
    for (const item of normalizedItems) {
      const product = sourceProductsById.get(item.productId);
      const isWholeFish = product?.fishInventoryMode === "whole_fish" || product?.wholeFishInventory === true;
      const isBulkPortions = product?.fishInventoryMode === "bulk_portions" ||
        (Array.isArray(product?.bulkPortionOptions) && product.bulkPortionOptions.length > 0) ||
        (Array.isArray(product?.bulkPortionWeightsKg) && product.bulkPortionWeightsKg.length > 0);

      if (isWholeFish) {
        if (!item.fishBatchId || item.hasWeightVariant || item.minWeightKgPerUnit != null || item.maxWeightKgPerUnit != null) {
          throw new Error("Invalid checkout item");
        }
        const batch = (product.batches ?? []).find((entry: any) =>
          String(entry?._id ?? entry?.batchId ?? "") === item.fishBatchId,
        );
        const key = `${item.productId}:${item.fishBatchId}`;
        const existing = selectedBatchRequests.get(key);
        const batchExpiry = batch?.expiryDate ? new Date(batch.expiryDate) : null;
        const activeBatch = Boolean(
          batch &&
          (!batchExpiry || batchExpiry > new Date()) &&
          Number(batch.quantity ?? 0) > 0
        );
        const batchQuantity = activeBatch ? Math.max(0, Number(batch.quantity ?? 0)) : 0;
        const requested = (existing?.requested ?? 0) + item.quantity;
        selectedBatchRequests.set(key, {
          productId: item.productId,
          batchId: item.fishBatchId,
          name: String(product?.name ?? item.name ?? "Fish"),
          requested,
          available: batchQuantity,
        });
        if (!activeBatch && !skipAvailability) continue;
        if (!batch) {
          throw new Error("Invalid checkout item");
        }
        if (batchExpiry && batchExpiry <= new Date()) {
          throw new Error("Invalid checkout item");
        }

        const batchWeightKg = Number(batch.fishWeightKg);
        const expectedPrice = skipAvailability
          ? getWholeFishPreorderPrice(product, batch)
          : (() => {
              const pricePerKg = Number(batch.fishPricePerKg ?? product.fishPricePerKg ?? product.price);
              const storedFishPrice = batch.fishPrice == null ? Number.NaN : Number(batch.fishPrice);
              return Number.isFinite(pricePerKg) && pricePerKg > 0
                ? Math.round(batchWeightKg * pricePerKg)
                : Math.round(storedFishPrice);
            })();
        const suppliedPrice = item.price == null ? Number.NaN : Number(item.price);
        if (
          !Number.isFinite(batchWeightKg) ||
          batchWeightKg <= 0 ||
          (item.fishWeightKg != null && Math.abs(item.fishWeightKg - batchWeightKg) > 0.000001) ||
          (expectedPrice === null || !Number.isFinite(expectedPrice)) ||
          !Number.isFinite(suppliedPrice) ||
          Math.abs(expectedPrice - suppliedPrice) > 0.01
        ) {
          throw new Error("Invalid checkout item");
        }
        continue;
      }

      if (item.fishBatchId || item.fishWeightKg != null) {
        throw new Error("Invalid checkout item");
      }

      if (!item.hasWeightVariant) {
        if (isBulkPortions) throw new Error("Invalid checkout item");
        continue;
      }

      if (!isBulkPortions) throw new Error("Invalid checkout item");
      const configuredOptions: any[] =
        Array.isArray(product?.bulkPortionOptions) && product.bulkPortionOptions.length > 0
          ? product.bulkPortionOptions
          : (product?.bulkPortionWeightsKg ?? []).map((weightKg: unknown) => ({ weightKg }));
      const matchingOption = configuredOptions.find((option: any, index: number) => {
        if (item.bulkOptionId && getBulkOptionId(option, index) !== item.bulkOptionId) return false;
        const minWeightKg = option?.minWeightKg == null ? null : Number(option.minWeightKg);
        const maxWeightKg = option?.maxWeightKg == null ? null : Number(option.maxWeightKg);
        const hasRange = minWeightKg != null && maxWeightKg != null &&
          Number.isFinite(minWeightKg) && Number.isFinite(maxWeightKg) &&
          Math.abs(minWeightKg - maxWeightKg) > 0.000001;
        const expectedMin = hasRange ? minWeightKg : null;
        const expectedMax = hasRange ? maxWeightKg : null;
        const configuredWeightKg = option?.weightKg == null
          ? minWeightKg != null && maxWeightKg != null
            ? (minWeightKg + maxWeightKg) / 2
            : Number.NaN
          : Number(option.weightKg);
        const weightKg = Number.isFinite(configuredWeightKg)
          ? Math.round(configuredWeightKg * 1000) / 1000
          : Number.NaN;
        const sameWeight = Number.isFinite(weightKg) && Math.abs(weightKg - item.stockPerUnit) < 0.000001;
        const sameMin = expectedMin == null
          ? item.minWeightKgPerUnit == null
          : item.minWeightKgPerUnit != null && Math.abs(expectedMin - item.minWeightKgPerUnit) < 0.000001;
        const sameMax = expectedMax == null
          ? item.maxWeightKgPerUnit == null
          : item.maxWeightKgPerUnit != null && Math.abs(expectedMax - item.maxWeightKgPerUnit) < 0.000001;
        return sameWeight && sameMin && sameMax;
      });
      const pricePerKg = Number(product?.fishPricePerKg ?? product?.price);
      const expectedPrice = getBulkPortionPreorderPrice(product, item.stockPerUnit);
      const suppliedPrice = item.price == null ? Number.NaN : Number(item.price);
      if (
        !matchingOption ||
        !Number.isFinite(pricePerKg) ||
        pricePerKg <= 0 ||
        expectedPrice === null ||
        !Number.isFinite(suppliedPrice) ||
        Math.abs(expectedPrice - suppliedPrice) > 0.01
      ) {
        throw new Error("Invalid checkout item");
      }
    }

    const aggregated = new Map<string, CheckoutStockLine>();
    const missingNames = new Map<string, string>();
    const addLine = (productId: unknown, quantity: number, name?: string, stockPerUnit = 1) => {
      const id = String(productId ?? "").trim();
      if (
        !id ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        !Number.isFinite(stockPerUnit) ||
        stockPerUnit <= 0
      ) {
        throw new Error("Invalid checkout item");
      }
      const existing = aggregated.get(id);
      aggregated.set(id, {
        productId: id,
        quantity: (existing?.quantity ?? 0) + quantity,
        stockPerUnit: 1,
        requestedStock: (existing?.requestedStock ?? 0) + quantity * stockPerUnit,
        name: existing?.name ?? name,
      });
      if (name && !missingNames.has(id)) missingNames.set(id, name);
    };

    for (const rawItem of normalizedItems) {
      const { productId, quantity, stockPerUnit } = rawItem;
      const product = sourceProductsById.get(productId);
      if (product) {
        addLine(productId, quantity, product.name ?? rawItem.name, stockPerUnit);
        continue;
      }

      const combo = sourceCombosById.get(productId);
      if (!combo || combo.isActive === false || !Array.isArray(combo.includes) || combo.includes.length === 0) {
        addLine(productId, quantity, combo?.name ?? rawItem.name);
        continue;
      }

      for (const include of combo.includes) {
        const componentQuantity = Number(include.quantity ?? 1);
        const requiredQuantity = quantity * componentQuantity;
        if (!Number.isInteger(componentQuantity) || componentQuantity <= 0) {
          throw new Error("Invalid combo inventory configuration");
        }
        addLine(include.productId, requiredQuantity, include.label ?? combo.name);
      }
    }

    const productIds = [...aggregated.keys()].filter((id) => /^[a-f\d]{24}$/i.test(id));
    const missingProductIds = productIds.filter((id) => !sourceProductsById.has(id));
    const additionalProducts = missingProductIds.length
      ? await hub.Product.find({ _id: { $in: missingProductIds } }).lean() as any[]
      : [];
    const productsById = new Map(sourceProductsById);
    for (const product of additionalProducts) {
      productsById.set(String(product._id), product);
    }
    const lines = [...aggregated.values()];
    const unavailableItems = findCheckoutStockIssues(lines, productsById, missingNames);
    for (const batch of selectedBatchRequests.values()) {
      if (batch.available < batch.requested) {
        unavailableItems.push({
          productId: batch.productId,
          name: batch.name,
          requested: batch.requested,
          available: batch.available,
        });
      }
    }

    return {
      inStock: skipAvailability || unavailableItems.length === 0,
      unavailableItems: skipAvailability ? [] : unavailableItems,
    };
  };

  // ── Inline mappers ──────────────────────────────────────────────────────
  const toProduct = (doc: any) => {
    const now = new Date();

    // Internal inventory batches (managed by this app)
    const allInvBatches: any[] = doc.inventoryBatches ?? [];
    const activeInvBatches = allInvBatches.filter((b: any) => {
      if (b.remainingTime === "expired") return false;
      if (b.expiryDate && new Date(b.expiryDate) <= now) return false;
      return true;
    });

    // External admin batches (stored in the `batches` field by the separate admin system)
    const allExtBatches: any[] = doc.batches ?? [];
    const activeExtBatches = allExtBatches.filter((b: any) => {
      if (b.expiryDate && new Date(b.expiryDate) <= now) return false;
      return true;
    });

    const hasAnyBatches = allInvBatches.length > 0 || allExtBatches.length > 0;
    const hasActiveBatches = activeInvBatches.length > 0 || activeExtBatches.length > 0;

    // If product has batches and ALL are expired, mark as unavailable
    const batchExpired = hasAnyBatches && !hasActiveBatches;
    // Match the same authoritative inventory source used by checkout. The
    // separate POS `batches` field is not decremented by storefront orders.
    const availableQty = getCheckoutAvailableQuantity(doc, now);
    const pricePerKg = Number(doc.fishPricePerKg ?? doc.price);
    const rawInventoryMode = String(doc.fishInventoryMode ?? "").toLowerCase();
    const hasBulkOptions =
      (Array.isArray(doc.bulkPortionOptions) && doc.bulkPortionOptions.length > 0) ||
      (Array.isArray(doc.bulkPortionWeightsKg) && doc.bulkPortionWeightsKg.length > 0);
    const fishInventoryMode = rawInventoryMode === "whole_fish" || doc.wholeFishInventory === true
      ? "whole_fish"
      : rawInventoryMode === "bulk_portions" || hasBulkOptions
        ? "bulk_portions"
        : "standard";
    const isWholeFish = fishInventoryMode === "whole_fish";
    const isBulkPortions = fishInventoryMode === "bulk_portions";
    const catalogPrice = getCatalogProductPrice(doc, isWholeFish || isBulkPortions);
    const formatWeightKg = (weightKg: number) => {
      const grams = Math.round(weightKg * 1000);
      return grams >= 1000
        ? `${Number((grams / 1000).toFixed(3))} kg`
        : `${grams} g`;
    };

    const configuredBulkOptions: any[] =
      Array.isArray(doc.bulkPortionOptions) && doc.bulkPortionOptions.length > 0
        ? doc.bulkPortionOptions
        : (doc.bulkPortionWeightsKg ?? []).map((weightKg: unknown) => ({ weightKg }));
    const bulkSaleOptions = isBulkPortions && Number.isFinite(pricePerKg) && pricePerKg > 0
      ? configuredBulkOptions
          .map((option: any, index: number) => {
            const minWeightKg = option?.minWeightKg == null ? null : Number(option.minWeightKg);
            const maxWeightKg = option?.maxWeightKg == null ? null : Number(option.maxWeightKg);
            const rawWeightKg = option?.weightKg == null
              ? minWeightKg != null && maxWeightKg != null
                ? (minWeightKg + maxWeightKg) / 2
                : Number.NaN
              : Number(option.weightKg);
            const weightKg = Number.isFinite(rawWeightKg)
              ? Math.round(rawWeightKg * 1000) / 1000
              : Number.NaN;
            const hasIncompleteRange = (minWeightKg == null) !== (maxWeightKg == null);
            if (
              !Number.isFinite(weightKg) ||
              weightKg <= 0 ||
              hasIncompleteRange ||
              (minWeightKg != null && (!Number.isFinite(minWeightKg) || minWeightKg <= 0)) ||
              (maxWeightKg != null && (!Number.isFinite(maxWeightKg) || maxWeightKg <= 0)) ||
              (minWeightKg != null && maxWeightKg != null && minWeightKg > maxWeightKg)
            ) return null;
            const hasRange = minWeightKg != null && maxWeightKg != null && minWeightKg !== maxWeightKg;
            const averageWeightLabel = hasRange ? formatWeightKg(weightKg) : null;
            const label = hasRange
              ? `${formatWeightKg(minWeightKg)}–${formatWeightKg(maxWeightKg)}`
              : formatWeightKg(weightKg);
            return {
              optionId: getBulkOptionId(option, index),
              weightKg,
              label,
              weightLabel: label,
              price: Math.round(pricePerKg * weightKg),
              minWeightKg: hasRange ? minWeightKg : null,
              maxWeightKg: hasRange ? maxWeightKg : null,
              averageWeightLabel,
              availableQuantity: Math.max(0, Math.floor((availableQty + 1e-9) / weightKg)),
              pieces: typeof option?.pieces === "string" && option.pieces.trim() ? option.pieces.trim() : null,
              serves: typeof option?.serves === "string" && option.serves.trim() ? option.serves.trim() : null,
            };
          })
          .filter((option: any) => option && Number.isFinite(option.price) && option.price >= 0)
      : [];

    const fishBatches = isWholeFish
      ? activeExtBatches
          .map((batch: any) => {
            const quantity = Number(batch.quantity ?? 0);
            const weightKg = Number(batch.fishWeightKg);
            const batchRate = Number(batch.fishPricePerKg ?? pricePerKg);
            const rawPrice = Number.isFinite(batchRate) && batchRate > 0
              ? Math.round(weightKg * batchRate)
              : batch.fishPrice == null
                ? Number.NaN
                : Number(batch.fishPrice);
            if (
              !(batch._id ?? batch.batchId) ||
              !Number.isFinite(quantity) ||
              quantity <= 0 ||
              !Number.isFinite(weightKg) ||
              weightKg <= 0 ||
              !Number.isFinite(rawPrice) ||
              rawPrice < 0
            ) return null;
            return {
              batchId: String(batch._id ?? batch.batchId),
              batchNumber: batch.batchNumber == null ? null : String(batch.batchNumber),
              weightKg,
              price: Math.round(rawPrice),
              quantity,
              expiryDate: batch.expiryDate ? new Date(batch.expiryDate).toISOString() : null,
              pieces: typeof batch.pieces === "string" && batch.pieces.trim() ? batch.pieces.trim() : null,
              serves: typeof batch.serves === "string" && batch.serves.trim() ? batch.serves.trim() : null,
            };
          })
          .filter((batch: any) => batch != null)
      : [];
    const weightVariants = isWholeFish
      ? fishBatches.map((batch: any) => ({
          weightKg: batch.weightKg,
          label: formatWeightKg(batch.weightKg),
          price: batch.price,
          batchId: batch.batchId,
          batchNumber: batch.batchNumber,
          availableQuantity: batch.quantity,
          saleType: "whole_fish" as const,
          pieces: batch.pieces,
          serves: batch.serves,
        }))
      : bulkSaleOptions
          .filter((option: any) => option.availableQuantity > 0)
          .map((option: any) => ({
            ...option,
            saleType: "bulk_portion" as const,
          }));
    const preorderWeightVariants = isWholeFish
      ? activeExtBatches
          .map((batch: any) => {
            const weightKg = Number(batch.fishWeightKg);
            const batchRate = Number(batch.fishPricePerKg ?? pricePerKg);
            const price = Number.isFinite(batchRate) && batchRate > 0
              ? Math.round(weightKg * batchRate)
              : Number(batch.fishPrice);
            const batchId = batch._id ?? batch.batchId;
            if (!batchId || !Number.isFinite(weightKg) || weightKg <= 0 || !Number.isFinite(price) || price < 0) return null;
            return {
              weightKg,
              label: formatWeightKg(weightKg),
              price,
              batchId: String(batchId),
              batchNumber: batch.batchNumber == null ? null : String(batch.batchNumber),
              availableQuantity: Math.max(0, Number(batch.quantity ?? 0)),
              saleType: "whole_fish" as const,
              pieces: typeof batch.pieces === "string" && batch.pieces.trim() ? batch.pieces.trim() : null,
              serves: typeof batch.serves === "string" && batch.serves.trim() ? batch.serves.trim() : null,
            };
          })
          .filter((batch: any) => batch != null)
      : bulkSaleOptions.map((option: any) => ({
          ...option,
          saleType: "bulk_portion" as const,
        }));
    const noSellableOptions = (isWholeFish && fishBatches.length === 0) ||
      (isBulkPortions && weightVariants.length === 0);
    const effectiveStatus = batchExpired || availableQty <= 0 || noSellableOptions
      ? "unavailable"
      : doc.status;
    const marketHistory = getYesterdayAndTodayHistory(doc.priceHistory, now);
    const displayUnit = isWholeFish || isBulkPortions ? "per kg" : doc.unit ?? null;
    return {
      id: doc._id.toString(), name: doc.name, category: doc.category,
      subCategory: doc.subCategory ?? null, status: effectiveStatus,
      limitedStockNote: doc.limitedStockNote ?? null, price: catalogPrice,
      marketMovement: getMarketMovement(catalogPrice, doc.priceHistory, now),
      marketRange: getDailyPriceRange(catalogPrice, doc.priceHistory, now),
      marketHistory,
      originalPrice: doc.originalPrice ?? null, unit: displayUnit,
      variantGroupId: doc.variantGroupId == null ? null : String(doc.variantGroupId),
      variantLabel: doc.variantLabel == null ? null : String(doc.variantLabel),
      fishInventoryMode,
      wholeFishInventory: isWholeFish,
      fishPricePerKg: Number.isFinite(pricePerKg) && pricePerKg > 0 ? pricePerKg : null,
      cuttingMethods: Array.isArray(doc.cuttingMethods)
        ? doc.cuttingMethods.filter((method: unknown) => typeof method === "string")
        : [],
      bulkSaleOptions,
      fishBatches,
      imageUrl: doc.imageUrl ?? null,
      isArchived: doc.isArchived ?? false,
      updatedAt: doc.updatedAt, sectionId: doc.sectionId ?? null,
      description: doc.description ?? null,
      grossWeight: doc.grossWeight == null ? null : String(doc.grossWeight),
      netWeight: doc.netWeight == null
        ? (doc.variantLabel == null ? null : String(doc.variantLabel))
        : String(doc.netWeight),
      weightVariants,
      preorderWeightVariants,
      pieces: doc.pieces ?? null, serves: doc.serves ?? null,
      discountPct: doc.discountPct ?? null, quantity: doc.quantity ?? null,
      availableQty, batchExpired,
      // The external admin has used both spellings over time; normalize them
      // into the single storefront field while treating missing values as normal.
      preorderMode: normalizePreorderMode(doc.preorderMode ?? doc.preOrderMode),
      preorderAvailability: normalizePreorderAvailability(doc.preorderAvailability),
      couponIds: (doc.couponIds ?? []).map((id: any) => id.toString()),
      recipes: (doc.recipes ?? []).map((r: any) => ({
        title: r.title ?? "", description: r.description ?? "",
        image: r.image ?? "", totalTime: r.totalTime ?? "",
        prepTime: r.prepTime ?? "", cookTime: r.cookTime ?? "",
        servings: r.servings ?? 2, difficulty: r.difficulty ?? "Medium",
        ingredients: (r.ingredients ?? []).map((i: any) => String(i)),
        method: (r.method ?? []).map((m: any) => String(m)),
      })),
    };
  };

  const toCoupon = (doc: any) => ({
    id: doc._id.toString(), code: doc.code, title: doc.title,
    description: doc.description, type: doc.type, discountValue: doc.discountValue,
    minOrderAmount: doc.minOrderAmount ?? 0, maxUsage: doc.maxUsage ?? null,
    isFirstTimeOnly: doc.isFirstTimeOnly ?? false,
    isActive: doc.isActive ?? true, applicableCategories: doc.applicableCategories ?? [],
    expiresAt: doc.expiresAt ?? null, color: doc.color ?? "",
    visibleOnWebsite: doc.visibleOnWebsite ?? true,
    applicableCustomers: (doc.applicableCustomers ?? []).map((id: any) => id.toString()),
    createdAt: doc.createdAt, updatedAt: doc.updatedAt,
  });
  const toSection = (doc: any) => ({
    id: doc._id.toString(), title: doc.title, type: doc.type ?? "products",
    sortOrder: doc.sortOrder ?? 0, isActive: doc.isActive ?? true,
  });
  const toBulkOffer = (doc: any) => ({
    id: String(doc._id),
    name: String(doc.name ?? "").trim(),
    sectionId: String(doc.sectionId ?? ""),
    sortOrder: Number.isFinite(Number(doc.sortOrder)) ? Number(doc.sortOrder) : 0,
    isActive: doc.isActive !== false,
    items: (Array.isArray(doc.items) ? doc.items : []).flatMap((raw: any) => {
      const productId = String(raw?.productId ?? "").trim();
      if (!productId) return [];
      const rawOverride = raw?.priceOverride;
      const priceOverride = rawOverride == null ? null : Number(rawOverride);
      if (priceOverride != null && (!Number.isFinite(priceOverride) || priceOverride < 0)) return [];
      return [{
        productId,
        priceOverride,
        isFree: raw?.isFree === true,
        weightOptions: (Array.isArray(raw?.weightOptions) ? raw.weightOptions : []).flatMap((option: any) => {
          const id = String(option?.id ?? "").trim();
          const weight = String(option?.weight ?? "").trim();
          const rawWeightOverride = option?.priceOverride;
          const weightPriceOverride = rawWeightOverride == null ||
            (typeof rawWeightOverride === "string" && rawWeightOverride.trim() === "")
            ? null
            : Number(rawWeightOverride);
          if (
            !id ||
            !weight ||
            (weightPriceOverride != null &&
              (!Number.isFinite(weightPriceOverride) || weightPriceOverride < 0))
          ) {
            return [];
          }
          const optionalText = (value: unknown) =>
            typeof value === "string" && value.trim() ? value.trim() : null;
          return [{
            id,
            weight,
            priceOverride: weightPriceOverride,
            pieces: optionalText(option?.pieces),
            serves: optionalText(option?.serves),
          }];
        }),
        cuttingOptions: (Array.isArray(raw?.cuttingOptions) ? raw.cuttingOptions : []).flatMap((option: any) => {
          const id = String(option?.id ?? "").trim();
          const name = String(option?.name ?? "").trim();
          const price = Number(option?.price);
          return id && name && Number.isFinite(price) && price >= 0
            ? [{ id, name, price }]
            : [];
        }),
      }];
    }),
  });
  const toCategory = (doc: any) => ({
    id: doc._id.toString(), name: doc.name, imageUrl: doc.imageUrl ?? null,
    sortOrder: doc.sortOrder ?? 0, isActive: doc.isActive ?? true,
    subCategories: (doc.subCategories ?? []).map((s: any) => ({ name: s.name, imageUrl: s.imageUrl ?? null })),
  });
  const toCarousel = (doc: any) => ({
    id: doc._id.toString(), imageUrl: doc.imageUrl, title: doc.title ?? null,
    linkUrl: doc.linkUrl ?? null, order: doc.order ?? 0, isActive: doc.isActive ?? true,
  });
  const toCombo = (doc: any) => ({
    id: doc._id.toString(), name: doc.name, description: doc.description ?? null,
    fullDescription: doc.fullDescription ?? null, serves: doc.serves ?? null,
    weight: doc.weight ?? null, imageUrl: doc.imageUrl ?? null, discountedPrice: doc.discountedPrice,
    originalPrice: doc.originalPrice, discount: doc.discount ?? 0,
    includes: (doc.includes ?? []).map((i: any) => ({ productId: i.productId, label: i.label })),
    tags: doc.tags ?? [], nutrition: (doc.nutrition ?? []).map((n: any) => ({ label: n.label, value: n.value, icon: n.icon ?? "" })),
    isActive: doc.isActive ?? true, sortOrder: doc.sortOrder ?? 0,
  });

  const getQuickOrderStore = async () => {
    const activeStores = await SubHubModel.find({ status: "Active" })
      .select("_id name dbName superHubId")
      .lean() as any[];
    if (activeStores.length !== 1 || !activeStores[0]?.dbName) {
      throw Object.assign(
        new Error("Quick Order requires exactly one active store to be configured."),
        { statusCode: 503, code: "QUICK_ORDER_STORE_NOT_CONFIGURED" },
      );
    }
    return {
      subHub: activeStores[0],
      hub: await getHubModels(String(activeStores[0].dbName)),
    };
  };

  const getQuickOrderCatalogProducts = (documents: any[]) => documents.flatMap((doc) => {
    const product = toProduct(doc);
    const productId = String(doc._id);
    if (
      doc.isArchived === true ||
      product.status === "unavailable" ||
      product.preorderMode === "preorder_only"
    ) return [];

    const variants: any[] = Array.isArray(product.weightVariants)
      ? product.weightVariants
      : [];
    if (variants.length > 0) {
      return variants.flatMap((variant) => {
        const kind = variant.batchId ? "fish" : variant.optionId ? "bulk" : null;
        const variantId = variant.batchId ?? variant.optionId;
        const price = Number(variant.price);
        const availableQuantity = Math.floor(Number(variant.availableQuantity));
        if (
          !kind ||
          !variantId ||
          !Number.isFinite(price) ||
          price <= 0 ||
          !Number.isFinite(availableQuantity) ||
          availableQuantity <= 0
        ) return [];
        return [{
          optionKey: buildQuickOrderOptionKey(productId, kind, String(variantId)),
          name: String(doc.name ?? ""),
          category: typeof doc.category === "string" ? doc.category : null,
          subCategory: typeof doc.subCategory === "string" ? doc.subCategory : null,
          cuttingMethods: normalizeCuttingMethods(doc.cuttingMethods),
          weight: String(variant.label ?? ""),
          unit: null,
          price,
          availableQuantity,
        }];
      });
    }

    const price = Number(product.price);
    const availableQuantity = Math.floor(Number(product.availableQty));
    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isFinite(availableQuantity) ||
      availableQuantity <= 0
    ) return [];
    const weight = [product.netWeight, product.grossWeight]
      .find((value) => typeof value === "string" && value.trim()) ?? null;
    return [{
      optionKey: buildQuickOrderOptionKey(productId, "standard"),
      name: String(doc.name ?? ""),
      category: typeof doc.category === "string" ? doc.category : null,
      subCategory: typeof doc.subCategory === "string" ? doc.subCategory : null,
      cuttingMethods: normalizeCuttingMethods(doc.cuttingMethods),
      weight,
      unit: product.unit ?? null,
      price,
      availableQuantity,
    }];
  });

  const resolveQuickOrderItems = (documents: any[], selections: QuickOrderCheckoutRequest["items"]) => {
    const documentsById = new Map(documents.map((doc) => [String(doc._id).toLowerCase(), doc]));
    return selections.map((selection) => {
      const option = parseQuickOrderOptionKey(selection.optionKey);
      if (!option) {
        throw Object.assign(new Error("One of the selected product options is invalid."), { statusCode: 400 });
      }
      const doc = documentsById.get(option.productId);
      if (!doc || doc.isArchived === true) {
        throw Object.assign(new Error("A selected product is no longer available. Refresh the catalog."), {
          statusCode: 409,
          code: "STOCK_UNAVAILABLE",
        });
      }
      const availableCuttingMethods = normalizeCuttingMethods(doc.cuttingMethods);
      const selectedCuttingMethods = selection.cuttingMethods ?? [];
      if (!isValidCuttingMethodSelection(selectedCuttingMethods, availableCuttingMethods)) {
        const message = availableCuttingMethods.length > 0
          ? `Choose one available cutting method for "${doc.name}" before checkout.`
          : `The cutting choices for "${doc.name}" changed. Refresh the catalog and try again.`;
        throw Object.assign(new Error(message), {
          statusCode: 400,
          code: availableCuttingMethods.length > 0 ? "CUTTING_METHOD_REQUIRED" : "CUTTING_METHOD_INVALID",
        });
      }
      const product = toProduct(doc);
      if (product.status === "unavailable" || product.preorderMode === "preorder_only") {
        throw Object.assign(new Error(`"${doc.name}" is no longer available. Refresh the catalog.`), {
          statusCode: 409,
          code: "STOCK_UNAVAILABLE",
        });
      }

      let price: number;
      let unit: string | null;
      let variantFields: Record<string, unknown> = {};
      if (option.kind === "standard") {
        if ((product.weightVariants ?? []).length > 0) {
          throw Object.assign(new Error("Choose a weight option for this product."), { statusCode: 400 });
        }
        price = Number(product.price);
        unit = product.unit == null ? null : String(product.unit);
        const availableQuantity = Math.floor(Number(product.availableQty));
        if (!Number.isFinite(availableQuantity) || selection.quantity > availableQuantity) {
          throw Object.assign(new Error(`"${doc.name}" no longer has that quantity available.`), {
            statusCode: 409,
            code: "STOCK_UNAVAILABLE",
          });
        }
      } else {
        const variant = (product.weightVariants ?? []).find((candidate: any) => {
          const expectedKey = candidate.batchId
            ? buildQuickOrderOptionKey(String(doc._id), "fish", String(candidate.batchId))
            : candidate.optionId
              ? buildQuickOrderOptionKey(String(doc._id), "bulk", String(candidate.optionId))
              : "";
          return expectedKey === selection.optionKey;
        });
        const expectedKind = option.kind === "fish" ? "fish" : "bulk";
        if (
          !variant ||
          (expectedKind === "fish" && !variant.batchId) ||
          (expectedKind === "bulk" && !variant.optionId)
        ) {
          throw Object.assign(new Error("That weight option changed. Refresh the catalog and review your order."), {
            statusCode: 409,
            code: "STOCK_UNAVAILABLE",
          });
        }
        const availableQuantity = Math.floor(Number(variant.availableQuantity));
        if (!Number.isFinite(availableQuantity) || selection.quantity > availableQuantity) {
          throw Object.assign(new Error(`"${doc.name}" no longer has that quantity available.`), {
            statusCode: 409,
            code: "STOCK_UNAVAILABLE",
          });
        }
        price = Number(variant.price);
        unit = String(variant.label ?? product.unit ?? "");
        variantFields = buildQuickOrderVariantOrderFields(variant);
      }
      if (!Number.isFinite(price) || price <= 0) {
        throw Object.assign(new Error(`Could not verify the current price for "${doc.name}".`), { statusCode: 409 });
      }
      return {
        productId: option.productId,
        quantity: selection.quantity,
        name: String(doc.name),
        price,
        basePrice: price,
        unit,
        imageUrl: doc.imageUrl == null ? null : String(doc.imageUrl),
        cuttingMethods: normalizeCuttingMethods(selectedCuttingMethods),
        ...variantFields,
      };
    });
  };

  app.get("/api/public/quick-order/catalog", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const { hub } = await getQuickOrderStore();
      const [documents, areas] = await Promise.all([
        hub.Product.find({ isArchived: { $ne: true } }).lean() as Promise<any[]>,
        getCityAreaOptions(hub),
      ]);
      const delivery = applyAutomaticNextDayDelivery({
        deliveryType: "delivery",
        orderType: "normal",
        scheduleType: "standard",
      });
      return res.json({
        products: getQuickOrderCatalogProducts(documents),
        areas: areas.map((area) => ({
          name: area.name,
          charge: area.charge,
          deliveryCharge: area.charge,
        })),
        deliveryDate: delivery.deliveryDate,
        deliveryWindow: delivery.nextDayOrder ? "next_morning" : "within_one_hour",
      });
    } catch (error: any) {
      return res.status(error?.statusCode ?? 503).json({
        code: error?.code ?? "QUICK_ORDER_CATALOG_UNAVAILABLE",
        message: error?.message ?? "The Quick Order catalog is unavailable. Please try again.",
      });
    }
  });

  // Products routes
  app.get(api.products.list.path, async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.json([]);
    const productFilter: Record<string, unknown> = { isArchived: { $ne: true } };
    const docs = await hub.Product.find(productFilter).lean();
    res.json(docs.map(toProduct));
  });

  app.post(api.products.create.path, requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = api.products.create.input.parse(req.body);
      const now = new Date();
      const priceHistory = input.price == null
        ? []
        : [{ price: input.price, changedAt: now, source: "created" }];
      const doc = await hub.Product.create({
        ...input,
        priceHistory,
        status: input.status ?? "available",
        updatedAt: now,
      });
      res.status(201).json(toProduct(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join('.') });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.patch(api.products.update.path, requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = api.products.update.input.parse(req.body);
      const existing = await hub.Product.findById(req.params.id).lean() as any;
      if (!existing) return res.status(404).json({ message: "Product not found" });

      const now = new Date();
      const rawExistingMode = String(existing.fishInventoryMode ?? "").toLowerCase();
      const existingUsesFishPerKgPricing =
        rawExistingMode === "whole_fish" ||
        rawExistingMode === "bulk_portions" ||
        existing.wholeFishInventory === true ||
        (Array.isArray(existing.bulkPortionOptions) && existing.bulkPortionOptions.length > 0) ||
        (Array.isArray(existing.bulkPortionWeightsKg) && existing.bulkPortionWeightsKg.length > 0);
      const hasPriceInput = Object.prototype.hasOwnProperty.call(input, "price");
      const existingCatalogPrice = getCatalogProductPrice(existing, existingUsesFishPerKgPricing);
      const priceChanged = hasPriceInput && input.price !== existingCatalogPrice;
      let update: Record<string, any> = { ...input, updatedAt: now };
      if (hasPriceInput && existingUsesFishPerKgPricing) {
        update.fishPricePerKg = input.price;
      }

      if (priceChanged) {
        const historyEntries: Array<{ price: number; changedAt: Date; source: "baseline" | "admin" }> = [];
        const existingHistory = Array.isArray(existing.priceHistory) ? existing.priceHistory : [];
        const previousPrice = existingCatalogPrice == null ? null : Number(existingCatalogPrice);

        if (
          existingHistory.length === 0 &&
          previousPrice !== null &&
          Number.isFinite(previousPrice)
        ) {
          historyEntries.push({
            price: previousPrice,
            changedAt: new Date(now.getTime() - 1),
            source: "baseline",
          });
        }

        if (input.price != null && Number.isFinite(input.price)) {
          historyEntries.push({
            price: input.price,
            changedAt: now,
            source: "admin",
          });
        }

        update = {
          $set: {
            ...input,
            ...(hasPriceInput && existingUsesFishPerKgPricing ? { fishPricePerKg: input.price } : {}),
            updatedAt: now,
          },
          ...(historyEntries.length > 0
            ? { $push: { priceHistory: { $each: historyEntries, $slice: -1000 } } }
            : {}),
        };
      }

      const doc = await hub.Product.findByIdAndUpdate(
        req.params.id,
        update,
        { new: true, runValidators: true }
      ).lean();
      if (!doc) return res.status(404).json({ message: "Product not found" });
      res.json(toProduct(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join('.') });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.post(api.products.bulkUpdateStatus.path, requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const { category, status } = api.products.bulkUpdateStatus.input.parse(req.body);
      await hub.Product.updateMany({ category }, { status, updatedAt: new Date() });
      res.json({ success: true });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.delete(api.products.delete.path, requireAuth, async (req, res) => {
    const hub = await getReqHubModels(req);
    if (hub) {
      await hub.Product.findByIdAndUpdate(req.params.id, { isArchived: true });
    }
    deleteImage(req.params.id);
    res.status(204).end();
  });

  // Image upload (in-memory)
  app.post("/api/products/:id/image", requireAuth, async (req: any, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", async () => {
      const buffer = Buffer.concat(chunks);
      const mimeType = req.headers["content-type"] || "image/jpeg";
      const id = req.params.id;
      setImage(id, buffer, mimeType);
      const imageUrl = `/api/products/${id}/image`;
      const hub = await getReqHubModels(req);
      if (hub) {
        await hub.Product.findByIdAndUpdate(id, { imageUrl, updatedAt: new Date() });
      }
      res.json({ imageUrl });
    });
    req.on("error", () => res.status(500).json({ message: "Upload failed" }));
  });

  // Image serve (from in-memory)
  app.get("/api/products/:id/image", (req, res) => {
    const img = getImage(req.params.id);
    if (!img) return res.status(404).end();
    res.setHeader("Content-Type", img.mimeType);
    res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
    res.setHeader("ETag", `"${req.params.id}"`);
    if (req.headers["if-none-match"] === `"${req.params.id}"`) {
      return res.status(304).end();
    }
    res.send(img.data);
  });

  // Inventory batch routes
  const toBatch = (b: any) => ({
    id: b._id.toString(),
    quantity: b.quantity,
    shelfLifeDays: b.shelfLifeDays,
    entryDate: b.entryDate,
    expiryDate: b.expiryDate ?? null,
    remainingTime: b.remainingTime ?? null,
  });

  app.get("/api/products/:id/batches", requireAuth, async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.status(400).json({ message: "No hub selected" });
    const doc = await hub.Product.findById(req.params.id).lean() as any;
    if (!doc) return res.status(404).json({ message: "Product not found" });
    const batches = ((doc.inventoryBatches ?? []) as any[])
      .sort((a: any, b: any) => new Date(a.entryDate).getTime() - new Date(b.entryDate).getTime());
    res.json(batches.map(toBatch));
  });

  app.post("/api/products/:id/batches", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertInventoryBatchSchema.parse(req.body);
      const doc = await hub.Product.findById(req.params.id).lean() as any;
      if (!doc) return res.status(404).json({ message: "Product not found" });
      const entryDate = new Date();
      const expiryDate = computeExpiryDate(entryDate, input.shelfLifeDays);
      const remainingTime = computeRemainingTime(expiryDate);
      const newBatch = { quantity: input.quantity, shelfLifeDays: input.shelfLifeDays, entryDate, expiryDate, remainingTime };
      const updatedDoc = await hub.Product.findByIdAndUpdate(
        req.params.id,
        {
          $push: { inventoryBatches: newBatch },
          $inc: { quantity: input.quantity },
          updatedAt: new Date(),
        },
        { new: true }
      ).lean() as any;
      const addedBatch = updatedDoc.inventoryBatches[updatedDoc.inventoryBatches.length - 1];
      res.status(201).json(toBatch(addedBatch));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join('.') });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.delete("/api/products/:id/batches/:batchId", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const doc = await hub.Product.findById(req.params.id).lean() as any;
      if (!doc) return res.status(404).json({ message: "Product not found" });
      const batch = (doc.inventoryBatches ?? []).find((b: any) => b._id.toString() === req.params.batchId) as any;
      if (!batch) return res.status(404).json({ message: "Batch not found" });
      await hub.Product.findByIdAndUpdate(
        req.params.id,
        {
          $pull: { inventoryBatches: { _id: batch._id } },
          $inc: { quantity: -batch.quantity },
          updatedAt: new Date(),
        }
      );
      res.status(204).end();
    } catch (err) {
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── Razorpay Payment Routes ──────────────────────────────────────────────
  const razorpay = (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
    ? new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET,
      })
    : null;

  if (!razorpay) {
    console.warn("[Razorpay] RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET not set — payment routes disabled");
  }

  app.post("/api/checkout/stock-check", async (req, res) => {
    try {
      const dbName = req.headers["x-hub-db"];
      const hub = await getCheckoutHubModels(dbName);
      if (!hub) {
        return res.status(400).json({ message: "Please select a valid delivery hub." });
      }
      const result = await validateCheckoutStock(
        hub,
        req.body?.items,
        req.body?.orderType === "preorder",
      );
      return res.json(result);
    } catch (err: any) {
      if (err?.message?.startsWith("Invalid ")) {
        return res.status(400).json({ message: err.message });
      }
      console.error("[checkout] Stock check failed:", err);
      return res.status(503).json({ message: "Could not verify item availability. Please try again." });
    }
  });

  const fetchVerifiedRazorpayPayment = async (
    razorpayOrderId: string,
    razorpayPaymentId: string,
  ) => {
    if (!razorpay) {
      throw new Error("Payment service not configured");
    }
    const payment = await (razorpay as any).payments.fetch(razorpayPaymentId);
    if (
      payment.order_id !== razorpayOrderId ||
      !isSuccessfulRazorpayStatus(payment.status)
    ) {
      return null;
    }
    return {
      id: String(payment.id),
      orderId: String(payment.order_id),
      amountPaise: Number(payment.amount ?? 0),
      amount: Number(payment.amount ?? 0) / 100,
      currency: String(payment.currency ?? ""),
    };
  };

  app.post("/api/razorpay/create-order", async (req, res) => {
    if (!razorpay) return res.status(503).json({ message: "Payment service not configured" });
    try {
      const { amount, orderPayload: rawOrderPayload } = req.body;
      const clientAttemptId = req.body?.clientAttemptId;
      if (!amount || typeof amount !== "number" || amount <= 0) {
        return res.status(400).json({ message: "Invalid amount" });
      }
      if (!isValidClientAttemptId(clientAttemptId)) {
        return res.status(400).json({ message: "A valid payment attempt ID is required." });
      }
      if (!rawOrderPayload || typeof rawOrderPayload !== "object" || Array.isArray(rawOrderPayload)) {
        return res.status(400).json({ message: "An order payload is required to start payment." });
      }
      const sessionCustomerPhone =
        String(req.session?.customerPhone ?? "").replace(/\D/g, "").slice(-10) || null;
      if (!sessionCustomerPhone && !TEMPORARY_GUEST_CHECKOUT_ENABLED) {
        return res.status(401).json({ message: "Please sign in before starting checkout." });
      }
      const sessionCustomer = sessionCustomerPhone
        ? await CustomerDbModel.findOne({ phone: sessionCustomerPhone }).select("_id email").lean() as any
        : null;
      let orderPayload = applyAutomaticNextDayDelivery(rawOrderPayload);
      orderPayload = {
        ...orderPayload,
        customerId: sessionCustomer?._id?.toString() ?? null,
        email: sessionCustomer?.email ?? null,
        ...(!sessionCustomerPhone
          ? { payments: (Array.isArray(orderPayload.payments) ? orderPayload.payments : []).filter((payment: any) => payment?.mode !== "wallet") }
          : {}),
      };
      const deliveryPhone = String(orderPayload.phone ?? "").replace(/\D/g, "").slice(-10);
      if (!/^[6-9]\d{9}$/.test(deliveryPhone)) {
        return res.status(400).json({ message: "Enter a valid 10-digit delivery phone number." });
      }
      let checkoutTotal = Number(orderPayload.total);
      const checkoutHub = orderPayload.hubDbName
        ? await getCheckoutHubModels(orderPayload.hubDbName)
        : null;
      if (
        !checkoutHub &&
        (orderPayload.items ?? []).some((item: any) => item?.offerId != null || item?.offerSectionId != null)
      ) {
        return res.status(400).json({ message: "Please select a valid delivery hub for Offer|Bulk products." });
      }
      if (orderPayload.orderType === "preorder" && !checkoutHub) {
        return res.status(400).json({ message: "Please select a valid delivery hub." });
      }
      if (checkoutHub) {
        const orderModeError = await validateStorefrontOrderMode(checkoutHub, orderPayload);
        if (orderModeError) return res.status(400).json({ message: orderModeError });
        try {
          orderPayload = {
            ...orderPayload,
            items: await prepareOfferBulkItems(checkoutHub, orderPayload.items ?? []),
          };
        } catch (offerPricingError: any) {
          return res.status(offerPricingError?.statusCode ?? 400).json({
            message: offerPricingError?.message ?? "Could not verify Offer|Bulk items.",
          });
        }
      }
      try {
        orderPayload = {
          ...orderPayload,
          items: await validateOrderAddOns(orderPayload.hubDbName, orderPayload.items ?? []),
        };
      } catch (addOnError: any) {
        return res.status(addOnError?.statusCode ?? 502).json({
          message: addOnError?.message ?? "Could not verify the selected add-ons.",
        });
      }
      if ((orderPayload.deliveryType ?? "delivery") === "delivery") {
        const hub = checkoutHub ?? await getCheckoutHubModels(orderPayload.hubDbName);
        if (!hub) {
          return res.status(400).json({ message: "Please select a valid delivery hub." });
        }
        orderPayload = await priceDeliveryOrderForCityArea(orderPayload, hub);
        const coupon = await calculateCouponDiscount(
          orderPayload,
          hub,
          Number(orderPayload.subtotal),
          String(req.session.customerPhone ?? "").replace(/\D/g, "").slice(-10) || null,
        );
        const slotCharge = await getInstantSlotCharge(orderPayload, hub);
        const deliveryCharge = Number(orderPayload.deliveryCharge ?? 0);
        checkoutTotal = Number(orderPayload.subtotal) - coupon.discount + deliveryCharge + slotCharge;
        orderPayload = {
          ...orderPayload,
          couponCode: coupon.code,
          discount: coupon.discount,
          discountAmount: coupon.discount,
          slotCharge,
          deliveryCharge,
          total: checkoutTotal,
        };
      } else if (
        checkoutHub &&
        (orderPayload.items ?? []).some((item: any) => item?.offerId != null || item?.offerSectionId != null)
      ) {
        const subtotal = sumPricedItems(orderPayload.items ?? []);
        const coupon = await calculateCouponDiscount(
          { ...orderPayload, subtotal },
          checkoutHub,
          subtotal,
          String(req.session.customerPhone ?? "").replace(/\D/g, "").slice(-10) || null,
        );
        const slotCharge = await getInstantSlotCharge(orderPayload, checkoutHub);
        checkoutTotal = subtotal - coupon.discount + slotCharge;
        orderPayload = {
          ...orderPayload,
          subtotal,
          couponCode: coupon.code,
          discount: coupon.discount,
          discountAmount: coupon.discount,
          deliveryCharge: 0,
          slotCharge,
          total: checkoutTotal,
        };
      }
      const walletAmount = (Array.isArray(orderPayload.payments) ? orderPayload.payments : [])
        .filter((payment: any) => payment?.mode === "wallet")
        .reduce((sum: number, payment: any) => sum + Number(payment.amount ?? 0), 0);
      const expectedAmountPaise = Math.round((checkoutTotal - walletAmount) * 100);
      if (
        !Number.isFinite(checkoutTotal) ||
        checkoutTotal <= 0 ||
        !Number.isFinite(walletAmount) ||
        expectedAmountPaise <= 0 ||
        Math.round(amount * 100) !== expectedAmountPaise
      ) {
        return res.status(400).json({ message: "Payment amount does not match the checkout total." });
      }
      if (orderPayload && typeof orderPayload === "object") {
        const hub = await getCheckoutHubModels(orderPayload.hubDbName);
        if (!hub) {
          return res.status(400).json({ message: "Please select a valid delivery hub." });
        }
        const cuttingMethodsError = await validateCuttingMethodsForHub(hub, orderPayload.items ?? []);
        if (cuttingMethodsError) {
          return res.status(400).json({ message: cuttingMethodsError });
        }
        const itemDetails = await resolveOrderItemDetailsForHub(
          hub,
          orderPayload.items ?? [],
          orderPayload.orderType === "preorder",
        );
        if (itemDetails.error) {
          return res.status(400).json({ message: itemDetails.error });
        }
        orderPayload = { ...orderPayload, items: itemDetails.items };
        let stockResult;
        try {
          stockResult = await validateCheckoutStock(
            hub,
            orderPayload.items,
            orderPayload.orderType === "preorder",
          );
        } catch (stockValidationErr: any) {
          if (stockValidationErr?.message?.startsWith("Invalid ")) {
            return res.status(400).json({ message: stockValidationErr.message });
          }
          throw stockValidationErr;
        }
        if (!stockResult.inStock) {
          const names = stockResult.unavailableItems.map((item: any) => item.name).join(", ");
          return res.status(409).json({
            code: "STOCK_UNAVAILABLE",
            message: names
              ? `${names} ${stockResult.unavailableItems.length === 1 ? "is" : "are"} no longer available in the requested quantity.`
              : "One or more items are no longer available in the requested quantity.",
            unavailableItems: stockResult.unavailableItems,
          });
        }

        try {
          const slotError = await validateTimeslotBeforeCheckout({
            hubDbName: orderPayload.hubDbName,
            timeslotId: orderPayload.timeslotId,
            deliveryDate: orderPayload.deliveryDate,
            scheduleType: orderPayload.scheduleType,
          });
          if (slotError) return res.status(400).json({ message: slotError });
        } catch (slotValidationErr) {
          console.error("[Razorpay] Pre-payment timeslot validation error:", slotValidationErr);
          return res.status(400).json({ message: "Could not validate the selected delivery slot." });
        }
      }
      const payloadHash = createPaymentAttemptFingerprint(expectedAmountPaise, orderPayload);
      const PendingCheckout = getPendingCheckoutModel();
      const existingAttempt = await PendingCheckout.findOne({ clientAttemptId }).lean() as any;
      if (existingAttempt) {
        const existingOrderId = String(existingAttempt.razorpayOrderId ?? "");
        const providerOrderReady = Boolean(existingOrderId && !existingOrderId.startsWith("RZP_INIT_"));
        const existingOrder = providerOrderReady
          ? await getOrderModel().findOne({ razorpayOrderId: existingOrderId }).lean() as any
          : null;
        const reuseDecision = evaluatePaymentAttemptReuse({
          storedPayloadHash: existingAttempt.payloadHash,
          requestedPayloadHash: payloadHash,
          providerOrderReady,
          finalizationStatus: existingAttempt.finalizationStatus,
          order: existingOrder,
        });
        if (reuseDecision === "payload_mismatch") {
          return res.status(409).json({ code: "CHECKOUT_CHANGED", message: "The cart changed during payment. Start a new checkout." });
        }
        if (reuseDecision === "still_preparing") {
          return res.status(409).json({ message: "This payment attempt is still being prepared. Please retry shortly." });
        }
        if (reuseDecision === "terminal") {
          return res.status(409).json({ code: "PAYMENT_ATTEMPT_TERMINAL", message: "This payment attempt has ended. Start a new checkout." });
        }
        const cancelToken = randomBytes(32).toString("hex");
        const attemptRefresh = await PendingCheckout.updateOne(
          { _id: existingAttempt._id, finalizationStatus: { $in: ["pending", "retryable"] } },
          { $set: { cancelTokenHash: hashRazorpayCancelToken(cancelToken), lastHeartbeatAt: new Date() } },
        );
        if (!attemptRefresh.matchedCount) {
          return res.status(409).json({
            code: "PAYMENT_ATTEMPT_TERMINAL",
            message: "This payment attempt has ended. Start a new checkout.",
          });
        }
        return res.json({
          order_id: existingOrderId,
          key_id: process.env.RAZORPAY_KEY_ID,
          amount: existingAttempt.amountPaise,
          currency: existingAttempt.currency ?? "INR",
          cancel_token: cancelToken,
          deliveryDate: existingAttempt.orderPayload?.deliveryDate,
          pendingPaymentExpiresAt: existingOrder.pendingPaymentExpiresAt,
        });
      }

      const cancelToken = randomBytes(32).toString("hex");
      let reservation: any;
      try {
        reservation = await PendingCheckout.create({
          razorpayOrderId: `RZP_INIT_${clientAttemptId}`,
          clientAttemptId,
          payloadHash,
          orderPayload,
          amountPaise: expectedAmountPaise,
          currency: "INR",
          finalizationStatus: "initiating",
          autoRecoveryEligible: false,
          cancelTokenHash: hashRazorpayCancelToken(cancelToken),
          createdAt: new Date(),
          pendingPaymentExpiresAt: null,
        });
      } catch (reservationError: any) {
        if (reservationError?.code === 11000) {
          return res.status(409).json({ message: "This payment attempt is already being prepared. Please retry shortly." });
        }
        throw reservationError;
      }
      let order: any;
      try {
        order = await razorpay.orders.create({
          amount: Math.round(amount * 100),
          currency: "INR",
          receipt: `ft_${Date.now()}`,
        });
      } catch (providerCreateError) {
        await PendingCheckout.deleteOne({ _id: reservation._id }).catch(() => undefined);
        throw providerCreateError;
      }

      // Payment must not be presented to the shopper unless the server has a
      // durable recovery payload and a provisional Order document for
      // webhook/reconciliation finalization.
      try {
        const storedCheckout = await PendingCheckout.findOneAndUpdate(
          { _id: reservation._id, finalizationStatus: "initiating" },
          {
            $set: {
              razorpayOrderId: order.id,
              orderPayload,
              amountPaise: order.amount,
              currency: order.currency,
              finalizationStatus: "pending",
              autoRecoveryEligible: true,
              finalizationAttempts: 0,
              finalizedOrderId: null,
              lastFinalizationError: null,
              cancelTokenHash: hashRazorpayCancelToken(cancelToken),
              lastHeartbeatAt: new Date(),
              backgroundedAt: null,
              visibilitySequence: 0,
              heartbeatWatchdogCheckedAt: null,
              heartbeatWatchdogFailedAt: null,
            },
          },
          { new: true },
        );
        if (!storedCheckout) throw new Error("Could not persist the Razorpay order reservation.");
      } catch (storeErr) {
        await PendingCheckout.deleteOne({ _id: reservation._id }).catch(() => undefined);
        console.error("[Razorpay] Failed to store pending checkout; payment order withheld:", storeErr);
        return res.status(503).json({
          message: "Could not safely prepare this payment. Please try again.",
        });
      }

      try {
        const walletPayments = (Array.isArray(orderPayload.payments) ? orderPayload.payments : [])
          .filter((payment: any) => payment?.mode === "wallet");
        const provisionalOrderPayload = {
          ...orderPayload,
          paymentStatus: "pending",
          paymentMode: "upi",
          upiVariant: null,
          upiTransactionId: null,
          paidAmount: 0,
          dueAmount: Math.max(0, checkoutTotal - walletAmount),
          payments: [
            ...walletPayments,
            { mode: "upi", amount, reference: "" },
          ],
          razorpayOrderId: order.id,
        };
        const port = process.env.PORT || "5000";
        const provisionalResponse = await fetch(`http://127.0.0.1:${port}/api/orders`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
              "X-FreshStockXchange-Payment-Finalizer": "1",
              "X-FreshStockXchange-Pending-Payment": "1",
          },
          body: JSON.stringify(provisionalOrderPayload),
        });
        if (!provisionalResponse.ok) {
          const details = await provisionalResponse.json().catch(() => ({})) as any;
          await Promise.allSettled([
            getPendingCheckoutModel().deleteOne({ razorpayOrderId: order.id }),
            getOrderModel().deleteOne({ razorpayOrderId: order.id, paymentStatus: "pending" }),
          ]);
          console.error(
            `[Razorpay] Could not create provisional order for ${order.id}:`,
            details?.message ?? provisionalResponse.status,
          );
          return res
            .status(provisionalResponse.status === 409 ? 409 : 503)
            .json(details?.message ? details : { message: "Could not safely prepare this payment. Please try again." });
        }
        const provisionalOrder = await provisionalResponse.json() as any;
        const pendingPaymentExpiresAt = new Date(provisionalOrder.pendingPaymentExpiresAt);
        if (!Number.isFinite(pendingPaymentExpiresAt.getTime())) {
          throw new Error("Pending order did not return its server-generated expiry.");
        }
        const expiryUpdate = await PendingCheckout.updateOne(
          { _id: reservation._id, razorpayOrderId: order.id },
          { $set: { pendingPaymentExpiresAt } },
        );
        if (!expiryUpdate.matchedCount) {
          throw new Error("Could not persist the Razorpay payment expiry.");
        }
      } catch (provisionalOrderErr) {
        await Promise.allSettled([
          getPendingCheckoutModel().deleteOne({ razorpayOrderId: order.id }),
          getOrderModel().deleteOne({ razorpayOrderId: order.id, paymentStatus: "pending" }),
        ]);
        console.error("[Razorpay] Failed to create provisional order:", provisionalOrderErr);
        return res.status(503).json({
          message: "Could not safely prepare this payment. Please try again.",
        });
      }

      return res.json({
        order_id: order.id,
        key_id: process.env.RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency,
        cancel_token: cancelToken,
        deliveryDate: orderPayload.deliveryDate,
        pendingPaymentExpiresAt: (
          await getPendingCheckoutModel().findOne({ razorpayOrderId: order.id }).select("pendingPaymentExpiresAt").lean() as any
        )?.pendingPaymentExpiresAt ?? null,
      });
    } catch (err: any) {
      console.error("[Razorpay] create-order error:", err);
      const statusCode = Number(err?.statusCode);
      if (statusCode === 400 || statusCode === 409) {
        return res.status(statusCode).json({
          message: err.message || "Checkout prices changed. Refresh your cart and try again.",
          ...(err.code ? { code: err.code } : {}),
        });
      }
      return res.status(500).json({ message: "Failed to create payment order" });
    }
  });

  const verifyPhonePePayment = async (phonepeOrderId: string, pending: any) => {
    const client = getPhonePeClient();
    if (!client) throw Object.assign(new Error("PhonePe is not configured."), { statusCode: 503 });
    const status = await client.getOrderStatus(phonepeOrderId);
    if (String(status.state ?? "").toUpperCase() !== "COMPLETED") {
      return { status, payment: null };
    }

    const amountPaise = Number(status.amount);
    if (!Number.isSafeInteger(amountPaise) || amountPaise !== Number(pending.amountPaise)) {
      throw Object.assign(new Error("PhonePe payment amount does not match this checkout."), { statusCode: 409 });
    }
    const completedPayment = [...(status.paymentDetails ?? [])]
      .reverse()
      .find((payment) =>
        String(payment.state ?? "").toUpperCase() === "COMPLETED" &&
        typeof payment.transactionId === "string" &&
        payment.transactionId.length > 0
      );
    if (!completedPayment?.transactionId) {
      throw Object.assign(new Error("PhonePe did not return a completed transaction reference."), { statusCode: 503 });
    }

    return {
      status,
      payment: {
        merchantOrderId: phonepeOrderId,
        transactionId: completedPayment.transactionId,
        amountPaise,
        amount: amountPaise / 100,
        currency: "INR",
      },
    };
  };

  app.get("/api/phonepe/config", (_req, res) => {
    return res.json({ enabled: Boolean(getPhonePeClient()) });
  });

  app.post("/api/phonepe/create-payment", async (req, res) => {
    const client = getPhonePeClient();
    if (!client) return res.status(503).json({ message: "PhonePe payment is not configured." });
    const sessionPhone =
      String(req.session?.customerPhone ?? "").replace(/\D/g, "").slice(-10);
    if (!sessionPhone && !TEMPORARY_GUEST_CHECKOUT_ENABLED) {
      return res.status(401).json({ message: "Please log in before starting PhonePe checkout." });
    }

    try {
      const clientAttemptId = req.body?.clientAttemptId;
      if (!isValidClientAttemptId(clientAttemptId)) {
        return res.status(400).json({ message: "A valid payment attempt ID is required." });
      }
      const parsedOrder = api.orders.create.input.safeParse(req.body?.orderPayload);
      if (!parsedOrder.success) {
        return res.status(400).json({ message: "The checkout details are incomplete. Please review your order." });
      }
      let orderPayload = applyAutomaticNextDayDelivery(parsedOrder.data as any);
      const orderPhone = String(orderPayload.phone ?? "").replace(/\D/g, "").slice(-10);
      if (!/^[6-9]\d{9}$/.test(orderPhone)) {
        return res.status(400).json({ message: "Enter a valid 10-digit delivery phone number." });
      }
      if (sessionPhone && orderPhone !== sessionPhone) {
        return res.status(403).json({ message: "The checkout customer does not match the signed-in account." });
      }
      const sessionCustomer = sessionPhone
        ? await CustomerDbModel.findOne({ phone: sessionPhone }).select("_id email").lean() as any
        : null;
      orderPayload = {
        ...orderPayload,
        customerId: sessionCustomer?._id?.toString() ?? null,
        email: sessionCustomer?.email ?? null,
        ...(!sessionPhone
          ? { payments: (Array.isArray(orderPayload.payments) ? orderPayload.payments : []).filter((payment: any) => payment?.mode !== "wallet") }
          : {}),
      };
      const amount = Number(req.body?.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ message: "Invalid payment amount." });
      }

      const hub = await getCheckoutHubModels(orderPayload.hubDbName);
      if (!hub) {
        return res.status(400).json({ message: "Please select a valid delivery hub." });
      }
      const orderModeError = await validateStorefrontOrderMode(hub, orderPayload);
      if (orderModeError) return res.status(400).json({ message: orderModeError });
      try {
        orderPayload = {
          ...orderPayload,
          items: await prepareOfferBulkItems(hub, orderPayload.items ?? []),
        };
      } catch (offerPricingError: any) {
        return res.status(offerPricingError?.statusCode ?? 400).json({
          message: offerPricingError?.message ?? "Could not verify Offer|Bulk items.",
        });
      }
      try {
        orderPayload = {
          ...orderPayload,
          items: await validateOrderAddOns(orderPayload.hubDbName, orderPayload.items ?? []),
        };
      } catch (addOnError: any) {
        return res.status(addOnError?.statusCode ?? 502).json({
          message: addOnError?.message ?? "Could not verify the selected add-ons.",
        });
      }
      const cuttingMethodsError = await validateCuttingMethodsForHub(hub, orderPayload.items ?? []);
      if (cuttingMethodsError) {
        return res.status(400).json({ message: cuttingMethodsError });
      }
      const itemDetails = await resolveOrderItemDetailsForHub(
        hub,
        orderPayload.items ?? [],
        orderPayload.orderType === "preorder",
      );
      if (itemDetails.error) {
        return res.status(400).json({ message: itemDetails.error });
      }
      orderPayload = { ...orderPayload, items: itemDetails.items };
      if ((orderPayload.deliveryType ?? "delivery") === "delivery") {
        orderPayload = await priceDeliveryOrderForCityArea(orderPayload, hub);
      }
      const stockResult = await validateCheckoutStock(
        hub,
        orderPayload.items,
        orderPayload.orderType === "preorder",
      );
      if (!stockResult.inStock) {
        const names = stockResult.unavailableItems.map((item: any) => item.name).join(", ");
        return res.status(409).json({
          code: "STOCK_UNAVAILABLE",
          message: names
            ? `${names} ${stockResult.unavailableItems.length === 1 ? "is" : "are"} no longer available in the requested quantity.`
            : "One or more items are no longer available in the requested quantity.",
          unavailableItems: stockResult.unavailableItems,
        });
      }

      const slotError = await validateTimeslotBeforeCheckout({
        hubDbName: orderPayload.hubDbName,
        timeslotId: orderPayload.timeslotId,
        deliveryDate: orderPayload.deliveryDate,
        scheduleType: orderPayload.scheduleType,
      });
      if (slotError) return res.status(400).json({ message: slotError });

      const productIds = [...new Set(
        (orderPayload.items ?? []).map((item: any) => String(item.productId ?? "").trim()),
      )];
      const validProductIds = productIds.filter((id) => /^[a-f\d]{24}$/i.test(id));
      const [productDocs, comboDocs] = validProductIds.length
        ? await Promise.all([
            hub.Product.find({ _id: { $in: validProductIds } }).lean() as Promise<any[]>,
            hub.Combo.find({ _id: { $in: validProductIds } }).lean() as Promise<any[]>,
          ])
        : [[], []];
      const productsById = new Map(productDocs.map((product: any) => [String(product._id), product]));
      const combosById = new Map(comboDocs.map((combo: any) => [String(combo._id), combo]));
      const trustedItems = (orderPayload.items ?? []).map((item: any) => {
        const id = String(item.productId ?? "").trim();
        const product = productsById.get(id);
        const combo = combosById.get(id);
        const legacyItemAreaCharge =
          Number(orderPayload.deliveryCharge ?? 0) === 0
            ? Number(orderPayload.cityAreaCharge ?? 0)
            : 0;
        if (product) {
        const hasValidatedSaleOption = item.weightKgPerUnit != null ||
          Boolean(item.fishBatchId) ||
          item.offerId != null || item.offerSectionId != null;
          const fishMode = ["whole_fish", "bulk_portions"].includes(
            String(product.fishInventoryMode ?? "").toLowerCase(),
          ) || product.wholeFishInventory === true;
          const catalogPrice = fishMode
            ? Number(product.fishPricePerKg ?? product.price)
            : Number(product.price);
          const basePrice = hasValidatedSaleOption
            ? Number(item.basePrice ?? Number(item.price) - legacyItemAreaCharge)
            : catalogPrice;
          const price = basePrice + legacyItemAreaCharge;
          if (
            product.isArchived ||
            (product.status === "unavailable" && orderPayload.orderType !== "preorder") ||
            !Number.isFinite(basePrice) ||
            basePrice < 0 ||
            !Number.isFinite(price) ||
            price < 0
          ) {
            throw Object.assign(new Error(`"${product.name}" is not available for online payment.`), { statusCode: 400 });
          }
          return {
            ...item,
            name: String(product.name),
            basePrice,
            price,
            cityArea: orderPayload.cityArea ?? null,
            cityAreaCharge: legacyItemAreaCharge,
            unit: hasValidatedSaleOption ? item.unit ?? product.unit ?? null : product.unit ?? item.unit ?? null,
            imageUrl: product.imageUrl ?? item.imageUrl ?? null,
          };
        }
        if (combo && combo.isActive !== false) {
          const basePrice = Number(combo.discountedPrice);
          const price = basePrice + legacyItemAreaCharge;
          if (!Number.isFinite(price) || price < 0) {
            throw Object.assign(new Error(`"${combo.name}" has an invalid price.`), { statusCode: 400 });
          }
          return {
            ...item,
            name: String(combo.name),
            basePrice,
            price,
            comboIncludes: (combo.includes ?? []).map((include: any, index: number) => ({
              productId: String(include.productId),
              label: String(include.label ?? "Combo item"),
              quantity: Math.max(1, Number(include.quantity ?? 1)),
              cuttingMethods: String(item.comboIncludes?.[index]?.productId) === String(include.productId) &&
                Array.isArray(item.comboIncludes?.[index]?.cuttingMethods)
                ? item.comboIncludes[index].cuttingMethods
                : [],
            })),
            cityArea: orderPayload.cityArea ?? null,
            cityAreaCharge: legacyItemAreaCharge,
            imageUrl: combo.imageUrl ?? item.imageUrl ?? null,
          };
        }
        throw Object.assign(new Error("One or more checkout items are no longer available."), { statusCode: 400 });
      });
      orderPayload.items = trustedItems;
      const subtotal = sumPricedItems(trustedItems);

      let discount = 0;
      const couponCode = String(orderPayload.couponCode ?? "").trim().toUpperCase();
      if (couponCode) {
        const coupon = await hub.Coupon.findOne({ code: couponCode, isActive: true }).lean() as any;
        if (!coupon) {
          return res.status(400).json({ message: "The applied coupon is no longer valid." });
        }
        if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
          return res.status(400).json({ message: "The applied coupon has expired." });
        }
        if (!sessionPhone && (coupon.isFirstTimeOnly || couponCode === "WELCOME100")) {
          return res.status(400).json({ message: "This coupon requires a verified customer account." });
        }
        if (Number(coupon.minOrderAmount ?? 0) > subtotal) {
          return res.status(400).json({ message: `Minimum order of ₹${coupon.minOrderAmount} is required for this coupon.` });
        }
        const customerRecord = await CustomerDbModel.findOne(
          { phone: sessionPhone },
          { activeCoupons: 1, usedCoupons: 1 },
        ).lean() as any;
        const couponId = String(coupon._id);
        const activeEntry = (customerRecord?.activeCoupons ?? []).find(
          (entry: any) => String(entry.couponId) === couponId,
        );
        const activeCount = activeEntry
          ? (activeEntry.usedCount != null ? Number(activeEntry.usedCount) : 1)
          : 0;
        const historicalCount = (customerRecord?.usedCoupons ?? []).filter(
          (entry: any) => String(entry.couponId) === couponId,
        ).length;
        const limit = coupon.isFirstTimeOnly || couponCode === "WELCOME100"
          ? 1
          : Number(coupon.maxUsage ?? 0) > 0
          ? Number(coupon.maxUsage)
          : null;
        if (limit !== null && activeCount + historicalCount >= limit) {
          return res.status(400).json({ message: "This coupon has reached its usage limit." });
        }
        discount = coupon.type === "flat"
          ? Math.min(Number(coupon.discountValue), subtotal)
          : Math.round((subtotal * Number(coupon.discountValue)) / 100);
      }
      let slotCharge = Number(orderPayload.slotCharge ?? orderPayload.instantDeliveryCharge ?? 0);
      if ((orderPayload.deliveryType ?? "delivery") === "delivery") {
        slotCharge = await getInstantSlotCharge(orderPayload, hub);
      }

      const deliveryCharge = Number(orderPayload.deliveryCharge ?? 0);
      const checkoutTotal = subtotal - discount + deliveryCharge + slotCharge;
      const walletAmount = (Array.isArray(orderPayload.payments) ? orderPayload.payments : [])
        .filter((payment: any) => payment?.mode === "wallet")
        .reduce((sum: number, payment: any) => sum + Number(payment.amount ?? 0), 0);
      const expectedAmountPaise = Math.round((checkoutTotal - walletAmount) * 100);
      if (
        !Number.isFinite(subtotal) ||
        !Number.isFinite(discount) ||
        !Number.isFinite(slotCharge) ||
        !Number.isFinite(walletAmount) ||
        walletAmount < 0 ||
        walletAmount > checkoutTotal ||
        checkoutTotal <= 0 ||
        expectedAmountPaise <= 0 ||
        Math.round(amount * 100) !== expectedAmountPaise
      ) {
        return res.status(400).json({ message: "Payment amount does not match the verified checkout total." });
      }

      const normalizedOrderPayload = {
        ...orderPayload,
        couponCode: couponCode || null,
        subtotal,
        discount,
        discountAmount: discount,
        slotCharge,
        deliveryCharge,
        total: checkoutTotal,
      };
      const payloadHash = createPaymentAttemptFingerprint(expectedAmountPaise, normalizedOrderPayload);
      const PendingPhonePe = getPhonePePendingCheckoutModel();
      const existingAttempt = await PendingPhonePe.findOne({ clientAttemptId }).lean() as any;
      if (existingAttempt) {
        const existingOrder = await getOrderModel().findOne({ phonepeOrderId: existingAttempt.phonepeOrderId }).lean() as any;
        const reuseDecision = evaluatePaymentAttemptReuse({
          storedPayloadHash: existingAttempt.payloadHash,
          requestedPayloadHash: payloadHash,
          providerOrderReady: Boolean(existingAttempt.redirectUrl),
          finalizationStatus: existingAttempt.finalizationStatus,
          order: existingOrder,
        });
        if (reuseDecision === "payload_mismatch") {
          return res.status(409).json({ code: "CHECKOUT_CHANGED", message: "The cart changed during payment. Start a new checkout." });
        }
        if (reuseDecision === "still_preparing") {
          return res.status(409).json({ message: "This payment attempt is still being prepared. Please retry shortly." });
        }
        if (reuseDecision === "terminal") {
          return res.status(409).json({ code: "PAYMENT_ATTEMPT_TERMINAL", message: "This payment attempt has ended. Start a new checkout." });
        }
        return res.json({
          phonepeOrderId: existingAttempt.phonepeOrderId,
          redirectUrl: existingAttempt.redirectUrl,
          deliveryDate: existingAttempt.orderPayload?.deliveryDate,
          pendingPaymentExpiresAt: existingOrder.pendingPaymentExpiresAt,
        });
      }
      const requestOrigin = String(req.get("origin") ?? `${req.protocol}://${req.get("host") ?? ""}`);
      let returnUrl: URL;
      try {
        const originUrl = new URL(requestOrigin);
        const isLocalHttp =
          originUrl.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(originUrl.hostname);
        if (originUrl.protocol !== "https:" && !isLocalHttp) {
          return res.status(400).json({ message: "A secure checkout return URL is required." });
        }
        returnUrl = new URL("/", originUrl.origin);
      } catch {
        return res.status(400).json({ message: "A valid checkout return URL is required." });
      }

      const phonepeOrderId = `FSX_${Date.now()}_${randomBytes(8).toString("hex")}`;
      returnUrl.searchParams.set("phonepeOrderId", phonepeOrderId);
      returnUrl.searchParams.set("clientAttemptId", clientAttemptId);
      try {
        await PendingPhonePe.create({
          phonepeOrderId,
          clientAttemptId,
          payloadHash,
          orderPayload: normalizedOrderPayload,
          amountPaise: expectedAmountPaise,
          currency: "INR",
          status: "initiating",
          finalizationStatus: "pending",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      } catch (reservationError: any) {
        if (reservationError?.code === 11000) {
          return res.status(409).json({ message: "This payment attempt is already being prepared. Please retry shortly." });
        }
        throw reservationError;
      }

      try {
        const checkout = await client.createPayment({
          phonepeOrderId,
          amountPaise: expectedAmountPaise,
          redirectUrl: returnUrl.toString(),
        });
        if (!checkout.redirectUrl) {
          throw new Error("PhonePe did not return a checkout URL.");
        }
        await PendingPhonePe.updateOne(
          { phonepeOrderId },
          {
            $set: {
              providerOrderId: checkout.orderId ?? null,
              redirectUrl: checkout.redirectUrl,
              status: "pending",
              updatedAt: new Date(),
            },
          },
        );
        const walletPayments = (normalizedOrderPayload.payments ?? [])
          .filter((payment: any) => payment?.mode === "wallet");
        const provisionalOrderPayload = {
          ...normalizedOrderPayload,
          phonepeOrderId,
          paymentStatus: "pending",
          paymentMode: "upi",
          paidAmount: 0,
          dueAmount: Math.max(0, checkoutTotal - walletAmount),
          payments: [
            ...walletPayments,
            { mode: "upi", amount: expectedAmountPaise / 100, reference: "" },
          ],
        };
        const port = process.env.PORT || "5000";
        const provisionalResponse = await fetch(`http://127.0.0.1:${port}/api/orders`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-FreshStockXchange-Payment-Finalizer": "1",
            "X-FreshStockXchange-Pending-PhonePe": "1",
          },
          body: JSON.stringify(provisionalOrderPayload),
        });
        if (!provisionalResponse.ok) {
          const details = await provisionalResponse.json().catch(() => ({})) as any;
          await PendingPhonePe.deleteOne({ phonepeOrderId });
          console.error("[PhonePe] Could not create provisional order:", details?.message ?? provisionalResponse.status);
          return res.status(provisionalResponse.status === 409 ? 409 : 503).json(
            details?.message ? details : { message: "Could not safely prepare this payment. Please try again." },
          );
        }
        const provisionalOrder = await provisionalResponse.json() as any;
        const pendingPaymentExpiresAt = new Date(provisionalOrder.pendingPaymentExpiresAt);
        if (!Number.isFinite(pendingPaymentExpiresAt.getTime())) {
          throw new Error("Pending order did not return its server-generated expiry.");
        }
        const expiryUpdate = await PendingPhonePe.updateOne(
          { phonepeOrderId },
          { $set: { pendingPaymentExpiresAt } },
        );
        if (!expiryUpdate.matchedCount) {
          throw new Error("Could not persist the PhonePe payment expiry.");
        }
        return res.json({
          phonepeOrderId,
          redirectUrl: checkout.redirectUrl,
          deliveryDate: orderPayload.deliveryDate,
          pendingPaymentExpiresAt,
        });
      } catch (paymentCreateError: any) {
        await Promise.allSettled([
          PendingPhonePe.deleteOne({ phonepeOrderId }),
        ]);
        console.error("[PhonePe] Checkout initialization failed.");
        return res.status(503).json({ message: "Could not open PhonePe checkout. Please try again." });
      }
    } catch (error: any) {
      if (error?.code === 11000) {
        return res.status(409).json({ message: "This payment attempt is already being prepared. Please retry shortly." });
      }
      console.error("[PhonePe] Could not prepare checkout:", error?.message ?? "unknown error");
      return res.status(503).json({
        message: error?.statusCode === 400 || error?.statusCode === 409
          ? error.message
          : "Could not prepare PhonePe checkout. Please try again.",
      });
    }
  });

  const finalizePhonePeCheckout = async (phonepeOrderId: string) => {
    const PendingPhonePe = getPhonePePendingCheckoutModel();
    const OrderModel = getOrderModel();
    const pending = await PendingPhonePe.findOne({ phonepeOrderId }).lean() as any;
    if (!pending?.orderPayload) {
      throw Object.assign(new Error("PhonePe checkout was not found."), { statusCode: 404 });
    }

    const existingOrder = await OrderModel.findOne({ phonepeOrderId }).lean() as any;
    if (existingOrder && ["paid", "completed"].includes(String(existingOrder.paymentStatus))) {
      await PendingPhonePe.updateOne(
        { phonepeOrderId },
        {
          $set: {
            status: "completed",
            finalizationStatus: "finalized",
            finalizedOrderId: String(existingOrder.orderId ?? ""),
            updatedAt: new Date(),
          },
        },
      );
      return { paid: true, order: existingOrder };
    }
    if (pending.finalizationStatus === "failed" || existingOrder?.paymentStatus === "failed") {
      return { paid: false, state: "FAILED" };
    }
    if (
      pending.finalizationStatus === "expired" ||
      !canCompletePendingPayment(existingOrder)
    ) {
      await PendingPhonePe.updateOne(
        { phonepeOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
        { $set: { status: "expired", finalizationStatus: "expired", updatedAt: new Date() } },
      );
      return { paid: false, state: "EXPIRED" };
    }

    let status: any;
    let payment: any;
    try {
      ({ status, payment } = await verifyPhonePePayment(phonepeOrderId, pending));
    } catch (error: any) {
      if (error?.statusCode === 409) {
        await PendingPhonePe.updateOne(
          { phonepeOrderId },
          {
            $set: {
              status: "completed",
              finalizationStatus: "manual_review",
              finalizationLockAt: null,
              lastError: "Provider payment details did not match the initiated checkout.",
              updatedAt: new Date(),
            },
          },
        );
        return { paid: false, state: "MANUAL_REVIEW" };
      }
      throw error;
    }
    const providerState = String(status.state ?? "PENDING").toUpperCase();
    if (!payment) {
      if (isDefinitiveProviderFailure(providerState)) {
        const now = new Date();
        const existingOrder = await OrderModel.findOne({ phonepeOrderId }).select("payments").lean() as any;
        const walletPayments = (existingOrder?.payments ?? [])
          .filter((entry: any) => entry?.mode === "wallet");
        const failedOrder = await OrderModel.findOneAndUpdate(
          {
            phonepeOrderId,
            paymentStatus: "pending",
            pendingPaymentExpiresAt: { $gt: now },
          },
          {
            $set: {
              paymentStatus: "failed",
              paymentMode: "upi",
              upiVariant: "PHONEPE",
              payments: [
                ...walletPayments,
                {
                  mode: "upi",
                  amount: Number(pending.amountPaise ?? 0) / 100,
                  reference: "",
                  status: "failed",
                },
              ],
              upiTransactionId: null,
              failedPaymentCleanupAt: createFailedPaymentCleanupAt(now),
              updatedAt: now,
            },
            $unset: { pendingPaymentExpiresAt: 1 },
          },
          { new: true },
        );
        if (!failedOrder) {
          await PendingPhonePe.updateOne(
            { phonepeOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
            { $set: { status: "expired", finalizationStatus: "expired", updatedAt: now } },
          );
          return { paid: false, state: "EXPIRED" };
        }
        await PendingPhonePe.updateOne(
          { phonepeOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
          {
            $set: {
              status: "failed",
              finalizationStatus: "failed",
              lastError: null,
              updatedAt: new Date(),
            },
          },
        );
      }
      return { paid: false, state: providerState };
    }

    const now = new Date();
    const staleLockBefore = new Date(now.getTime() - 2 * 60 * 1000);
    const claimed = await PendingPhonePe.findOneAndUpdate(
      {
        phonepeOrderId,
        pendingPaymentExpiresAt: { $gt: now },
        finalizationStatus: { $in: ["pending", "retryable", "processing"] },
        $or: [
          { finalizationStatus: { $ne: "processing" } },
          { finalizationLockAt: { $lte: staleLockBefore } },
          { finalizationLockAt: null },
        ],
      },
      {
        $set: {
          status: "completed",
          finalizationStatus: "processing",
          finalizationLockAt: now,
          lastError: null,
          updatedAt: now,
        },
        $inc: { finalizationAttempts: 1 },
      },
      { new: true },
    ).lean();
    if (!claimed) {
      const finalized = await OrderModel.findOne({ phonepeOrderId }).lean() as any;
      if (finalized && ["paid", "completed"].includes(String(finalized.paymentStatus))) {
        return { paid: true, order: finalized };
      }
      if (!canCompletePendingPayment(finalized)) {
        await PendingPhonePe.updateOne(
          { phonepeOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
          { $set: { status: "expired", finalizationStatus: "expired", updatedAt: new Date() } },
        );
        return { paid: false, state: "EXPIRED" };
      }
      throw Object.assign(new Error("PhonePe order finalization is already running. Retry shortly."), { statusCode: 503 });
    }

    try {
      const walletPayments = (pending.orderPayload.payments ?? [])
        .filter((entry: any) => entry?.mode === "wallet");
      const orderPayload = {
        ...pending.orderPayload,
        phonepeOrderId,
        paymentMode: "upi",
        paymentStatus: "paid",
        payments: [
          ...walletPayments,
          {
            mode: "upi",
            amount: payment.amount,
            reference: payment.transactionId,
            paidAt: new Date().toISOString(),
          },
        ],
        paidAmount: walletPayments.reduce(
          (sum: number, entry: any) => sum + Number(entry.amount ?? 0),
          0,
        ) + payment.amount,
        dueAmount: 0,
      };
      const port = process.env.PORT || "5000";
      const postOrder = (allowInventoryReview: boolean) => fetch(
        `http://127.0.0.1:${port}/api/orders`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-FreshStockXchange-Payment-Finalizer": "1",
            "X-FreshStockXchange-PhonePe-Finalizer": "1",
            ...(allowInventoryReview ? { "X-FreshStockXchange-Paid-Recovery": "1" } : {}),
          },
          body: JSON.stringify(orderPayload),
        },
      );

      let response = await postOrder(false);
      if (response.status === 409) {
        const conflict = await response.json().catch(() => ({})) as any;
        if (conflict.code === "STOCK_UNAVAILABLE") {
          response = await postOrder(true);
        } else {
          await PendingPhonePe.updateOne(
            { phonepeOrderId, finalizationStatus: "processing" },
            {
              $set: {
                status: "completed",
                finalizationStatus: "manual_review",
                finalizationLockAt: null,
                lastError: "The verified payment could not be matched to an order.",
                updatedAt: new Date(),
              },
            },
          );
          return { paid: false, state: "MANUAL_REVIEW" };
        }
      }
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) {
          await PendingPhonePe.updateOne(
            { phonepeOrderId, finalizationStatus: "processing" },
            {
              $set: {
                status: "completed",
                finalizationStatus: "manual_review",
                finalizationLockAt: null,
                lastError: "The verified payment needs manual order review.",
                updatedAt: new Date(),
              },
            },
          );
          return { paid: false, state: "MANUAL_REVIEW" };
        }
        throw new Error(`PhonePe order finalization returned HTTP ${response.status}.`);
      }
      const order = await response.json() as any;
      if (!["paid", "completed"].includes(String(order.paymentStatus))) {
        throw new Error("The PhonePe order was not saved as paid.");
      }
      await PendingPhonePe.updateOne(
        { phonepeOrderId },
        {
          $set: {
            status: "completed",
            finalizationStatus: "finalized",
            finalizationLockAt: null,
            finalizedOrderId: String(order.orderId ?? ""),
            lastError: null,
            updatedAt: new Date(),
          },
        },
      );
      return { paid: true, order };
    } catch (error) {
      await PendingPhonePe.updateOne(
        { phonepeOrderId, finalizationStatus: "processing" },
        {
          $set: {
            status: "completed",
            finalizationStatus: "retryable",
            finalizationLockAt: null,
            lastError: "The verified payment needs order finalization.",
            updatedAt: new Date(),
          },
        },
      );
      throw error;
    }
  };

  app.get("/api/phonepe/order-status/:phonepeOrderId", async (req, res) => {
    const phonepeOrderId = String(req.params.phonepeOrderId ?? "");
    if (!/^FSX_[A-Za-z0-9_-]{8,80}$/.test(phonepeOrderId)) {
      return res.status(400).json({ message: "Invalid PhonePe order ID." });
    }
    try {
      const result = await finalizePhonePeCheckout(phonepeOrderId);
      return res.json({
        paid: result.paid,
        state: result.paid ? "COMPLETED" : result.state,
        orderId: result.paid ? String(result.order?.orderId ?? "") : undefined,
        total: result.paid ? result.order?.total ?? null : null,
        deliveryDate: result.paid ? result.order?.deliveryDate ?? null : null,
      });
    } catch (error: any) {
      const statusCode = error?.statusCode === 404 ? 404 : 503;
      return res.status(statusCode).json({ message: error?.message || "Could not verify PhonePe payment." });
    }
  });

  const phonePeReconciliationTimer = setInterval(async () => {
    const client = getPhonePeClient();
    if (!client) return;
    try {
      const pendingCheckouts = await getPhonePePendingCheckoutModel().find({
        status: { $in: ["initiating", "pending", "completed"] },
        finalizationStatus: { $in: ["pending", "retryable", "processing"] },
        pendingPaymentExpiresAt: { $gt: new Date() },
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      }).sort({ createdAt: 1 }).limit(20).lean() as any[];
      for (const pending of pendingCheckouts) {
        try {
          await finalizePhonePeCheckout(String(pending.phonepeOrderId));
        } catch (error: any) {
          console.warn("[PhonePe] Pending checkout reconciliation will retry:", error?.message ?? "unknown error");
        }
      }
    } catch (error: any) {
      console.warn("[PhonePe] Could not scan pending checkouts:", error?.message ?? "unknown error");
    }
  }, 60_000);
  phonePeReconciliationTimer.unref?.();

  const finalizeCapturedRazorpayPayment = async (
    razorpayOrderId: string,
    razorpayPaymentId: string,
  ) => {
    const verifiedPayment = await fetchVerifiedRazorpayPayment(razorpayOrderId, razorpayPaymentId);
    if (!verifiedPayment) {
      throw Object.assign(new Error("Razorpay payment has not been captured."), { statusCode: 400 });
    }
    if (verifiedPayment.currency && verifiedPayment.currency !== "INR") {
      throw Object.assign(new Error("Razorpay payment currency does not match the checkout."), { statusCode: 400 });
    }

    const PendingCheckout = getPendingCheckoutModel();
    const OrderModel = getOrderModel();
    const pending = await PendingCheckout.findOne({ razorpayOrderId }).lean() as any;
    if (!pending?.orderPayload) {
      throw Object.assign(new Error("No recoverable checkout payload exists for this payment."), { statusCode: 503 });
    }
    if (pending.amountPaise != null && Number(pending.amountPaise) !== verifiedPayment.amountPaise) {
      throw Object.assign(new Error("Captured payment amount does not match the stored checkout."), { statusCode: 400 });
    }
    if (pending.currency && verifiedPayment.currency && pending.currency !== verifiedPayment.currency) {
      throw Object.assign(new Error("Captured payment currency does not match the stored checkout."), { statusCode: 400 });
    }

    const markFinalized = async (order: any) => {
      if (!isRazorpayOrderPaymentComplete(order?.paymentStatus)) {
        throw Object.assign(
          new Error("The captured payment has not been saved to the order yet."),
          { statusCode: 503 },
        );
      }
      await PendingCheckout.updateOne(
        { razorpayOrderId },
        {
          $set: {
            finalizationStatus: "finalized",
            finalizationLockAt: null,
            finalizedOrderId: order?.orderId ? String(order.orderId) : null,
            lastFinalizationError: null,
            lastAttemptAt: new Date(),
          },
        },
      );
      return order;
    };

    const findExistingOrder = () => OrderModel.findOne({
      $or: [
        { razorpayOrderId },
        { "payments.reference": razorpayPaymentId },
        { upiTransactionId: razorpayPaymentId },
      ],
    }).lean() as Promise<any>;

    const buildVerifiedOrderPayload = (sourcePayload: any) => {
      const walletPayments = (sourcePayload.payments ?? [])
        .filter((payment: any) => payment.mode === "wallet");
      return {
        ...sourcePayload,
        razorpayOrderId,
        ...buildSuccessfulRazorpayPaymentState({
          total: Number(sourcePayload.total ?? verifiedPayment.amount),
          paymentAmount: verifiedPayment.amount,
          paymentId: verifiedPayment.id,
          existingPayments: walletPayments,
        }),
      };
    };

    const ensureCapturedPaymentPersisted = async () => {
      let savedOrder = await OrderModel.findOne({ razorpayOrderId }).lean() as any;
      if (!savedOrder) {
        throw Object.assign(new Error("The storefront order has not been saved yet."), { statusCode: 503 });
      }
      if (isRazorpayOrderPaymentComplete(savedOrder.paymentStatus)) return savedOrder;

      if (!canCompletePendingPayment(savedOrder)) {
        throw Object.assign(new Error("This payment order has expired or is no longer pending."), { statusCode: 409 });
      }

      // A verified capture must never be acknowledged while the provisional
      // order still says pending. Repair that same document as a last-resort
      // path if the normal order endpoint returned success without persisting
      // the completed payment state. Flag Admin review because this fallback
      // intentionally does not repeat the full checkout validation.
      const paymentState = buildSuccessfulRazorpayPaymentState({
        total: Number(savedOrder.total ?? pending.orderPayload.total ?? verifiedPayment.amount),
        paymentAmount: verifiedPayment.amount,
        paymentId: verifiedPayment.id,
        existingPayments: savedOrder.payments,
      });
      const repaired = await OrderModel.findOneAndUpdate(
        {
          _id: savedOrder._id,
          razorpayOrderId,
          paymentStatus: "pending",
          pendingPaymentExpiresAt: { $gt: new Date() },
        },
        {
          $set: {
            ...paymentState,
            razorpayOrderId,
            inventoryReviewRequired: true,
            updatedAt: new Date(),
          },
          $unset: { pendingPaymentExpiresAt: 1 },
        },
        { new: true },
      ).lean() as any;
      if (isRazorpayOrderPaymentComplete(repaired?.paymentStatus)) return repaired;

      // Another finalizer may have completed the order between the read and
      // update. Read once more before reporting a retryable failure.
      savedOrder = await OrderModel.findOne({ razorpayOrderId }).lean() as any;
      if (isRazorpayOrderPaymentComplete(savedOrder?.paymentStatus)) return savedOrder;
      throw Object.assign(new Error("The captured payment is verified but the order is still pending."), { statusCode: 503 });
    };

    const postOrder = (orderPayload: any, allowInventoryReview: boolean) => {
      const port = process.env.PORT || "5000";
      return fetch(`http://127.0.0.1:${port}/api/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
              "X-FreshStockXchange-Payment-Finalizer": "1",
              ...(allowInventoryReview ? { "X-FreshStockXchange-Paid-Recovery": "1" } : {}),
        },
        body: JSON.stringify(orderPayload),
      });
    };

    const repairExistingOrder = async (existing: any) => {
      let orderToRepair = existing;
      const latestFinalization = !orderToRepair.orderId
        ? await PendingCheckout.findOne({ razorpayOrderId })
            .select("finalizationStatus finalizationLockAt")
            .lean() as any
        : null;
      const finalizationState = latestFinalization ?? pending;
      const hasActiveFinalizationLease =
        finalizationState.finalizationStatus === "processing" &&
        finalizationState.finalizationLockAt &&
        new Date(finalizationState.finalizationLockAt).getTime() > Date.now() - 2 * 60 * 1000;
      if (!orderToRepair.orderId && hasActiveFinalizationLease) {
        for (let attempt = 0; attempt < 12; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          const fresh = await OrderModel.findById(existing._id).lean() as any;
          if (fresh?.orderId) {
            orderToRepair = fresh;
            break;
          }
        }
        if (!orderToRepair.orderId) {
          throw Object.assign(new Error("The order is still being saved; retry shortly."), { statusCode: 503 });
        }
      }
      if (!isFtwStorefrontOrder(orderToRepair)) {
        throw Object.assign(new Error("This payment is linked to a non-storefront order and needs manual review."), { statusCode: 409 });
      }
      if (isRazorpayOrderPaymentComplete(orderToRepair.paymentStatus)) {
        return markFinalized(orderToRepair);
      }
      if (!canCompletePendingPayment(orderToRepair)) {
        await PendingCheckout.updateOne(
          { razorpayOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
          {
            $set: {
              finalizationStatus: orderToRepair.paymentStatus === "failed" ? "failed" : "expired",
              lastFinalizationError: "Payment arrived after the order was no longer payable.",
              finalizationLockAt: null,
            },
          },
        );
        throw Object.assign(new Error("This payment order has expired or is no longer pending."), { statusCode: 409 });
      }
      if (!orderToRepair.orderId) {
        const generatedOrderId = await generateOrderId();
        const assigned = await OrderModel.findOneAndUpdate(
          {
            _id: orderToRepair._id,
            $or: [{ orderId: null }, { orderId: { $exists: false } }, { orderId: "" }],
          },
          { $set: { orderId: generatedOrderId, updatedAt: new Date() } },
          { new: true },
        ).lean() as any;
        orderToRepair = assigned ?? await OrderModel.findById(orderToRepair._id).lean() as any;
        if (!orderToRepair?.orderId) {
          throw Object.assign(new Error("The storefront order number is still being assigned."), { statusCode: 503 });
        }
      }
      if (orderToRepair.paymentStatus === "pending") {
        const orderPayload = buildVerifiedOrderPayload(pending.orderPayload);
        let createResponse = await postOrder(orderPayload, false);
        if (createResponse.status === 409) {
          const conflict = await createResponse.json().catch(() => ({})) as any;
          if (conflict.code === "STOCK_UNAVAILABLE") {
            createResponse = await postOrder(orderPayload, true);
          } else {
            throw Object.assign(new Error("Order finalization was rejected."), { statusCode: 503 });
          }
        }
        if (!createResponse.ok) {
          throw Object.assign(new Error(`Order finalization endpoint returned ${createResponse.status}.`), { statusCode: 503 });
        }
        const finalized = await createResponse.json() as any;
        const savedOrder = await ensureCapturedPaymentPersisted();
        const finalizedOrderId = savedOrder.orderId ?? finalized.orderId;
        if (!finalizedOrderId) {
          throw Object.assign(new Error("The storefront order number has not been saved yet."), { statusCode: 503 });
        }
        return markFinalized({ ...savedOrder, orderId: finalizedOrderId });
      }
      const paymentState = buildSuccessfulRazorpayPaymentState({
        total: Number(orderToRepair.total ?? verifiedPayment.amount),
        paymentAmount: verifiedPayment.amount,
        paymentId: verifiedPayment.id,
        existingPayments: orderToRepair.payments,
      });
      const repaired = await OrderModel.findByIdAndUpdate(
        {
          _id: orderToRepair._id,
          paymentStatus: "pending",
          pendingPaymentExpiresAt: { $gt: new Date() },
        },
        {
          $set: { ...paymentState, razorpayOrderId, updatedAt: new Date() },
          $unset: { pendingPaymentExpiresAt: 1 },
        },
        { new: true },
      ).lean();
      return markFinalized({ ...(repaired ?? orderToRepair), id: String(orderToRepair._id) });
    };

    const existing = await findExistingOrder();
    if (existing) return repairExistingOrder(existing);
    const pendingExpiry = pending.pendingPaymentExpiresAt
      ? new Date(pending.pendingPaymentExpiresAt).getTime()
      : Number.NaN;
    if (!Number.isFinite(pendingExpiry) || Date.now() >= pendingExpiry) {
      await PendingCheckout.updateOne(
        { razorpayOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
        { $set: { finalizationStatus: "expired", lastFinalizationError: "Payment window expired." } },
      );
      throw Object.assign(new Error("This payment order has expired."), { statusCode: 409 });
    }
    throw Object.assign(
      new Error("The pending storefront order is missing and cannot be recreated."),
      { statusCode: 409 },
    );

  };

  const failQuickOrderPreparation = async (
    reservation: any,
    razorpayOrderId: string | null,
    reason: string,
  ) => {
    const now = new Date();
    await getPendingCheckoutModel().updateOne(
      { _id: reservation._id },
      {
        $set: {
          finalizationStatus: "failed",
          autoRecoveryEligible: false,
          finalizationLockAt: null,
          lastFinalizationError: reason,
          lastAttemptAt: now,
        },
      },
    );
    if (razorpayOrderId) {
      await getOrderModel().updateOne(
        { razorpayOrderId, paymentStatus: "pending" },
        {
          $set: {
            paymentStatus: "failed",
            failedPaymentCleanupAt: createFailedPaymentCleanupAt(now),
            updatedAt: now,
          },
        },
      );
    }
  };

  const quickOrderCheckoutResponse = (
    razorpayOrderId: string,
    amountPaise: number,
    currency: string,
    orderPayload: any,
  ) => ({
    razorpayKeyId: process.env.RAZORPAY_KEY_ID,
    razorpayOrderId,
    amount: amountPaise,
    currency,
    total: Number(orderPayload.total),
    deliveryDate: String(orderPayload.deliveryDate),
    deliveryWindow: orderPayload.nextDayOrder ? "next_morning" : "within_one_hour",
  });

  app.post("/api/public/quick-order/checkouts", async (req, res) => {
    if (!razorpay) {
      return res.status(503).json({ message: "Secure payment is not configured." });
    }
    res.setHeader("Cache-Control", "no-store");
    const rawAttemptId = String(req.get("Idempotency-Key") ?? "").trim();
    if (!isValidClientAttemptId(rawAttemptId)) {
      return res.status(400).json({ message: "A valid checkout attempt ID is required." });
    }

    let reservation: any = null;
    let providerOrderId: string | null = null;
    try {
      const parsed = quickOrderCheckoutRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Enter valid delivery details and select at least one product.",
        });
      }
      const customerPhoneDigits = parsed.data.customer.phone.replace(/\D/g, "");
      const customerPhone =
        customerPhoneDigits.length === 12 && customerPhoneDigits.startsWith("91")
          ? customerPhoneDigits.slice(2)
          : customerPhoneDigits;
      if (!/^[6-9]\d{9}$/.test(customerPhone)) {
        return res.status(400).json({ message: "Enter a valid 10-digit Indian mobile number." });
      }
      const customerEmail = parsed.data.customer.email.trim();
      if (customerEmail && !z.string().email().safeParse(customerEmail).success) {
        return res.status(400).json({ message: "Enter a valid email address or leave it blank." });
      }

      const { subHub, hub } = await getQuickOrderStore();
      const areaOptions = await getCityAreaOptions(hub);
      const cityArea = findCityAreaOption(areaOptions, parsed.data.customer.cityArea);
      if (!cityArea) {
        return res.status(400).json({ message: "Choose an active delivery area." });
      }
      const submittedAddress = parsed.data.customer.deliveryAddressDetail;
      if (
        normalizeCityAreaName(submittedAddress.cityArea) !==
        normalizeCityAreaName(cityArea.name)
      ) {
        return res.status(400).json({ message: "The selected delivery area does not match the address." });
      }
      const deliveryAddressDetail = {
        ...submittedAddress,
        _id: null,
        name: parsed.data.customer.name,
        phone: customerPhone,
        cityArea: cityArea.name,
        city: cityArea.name,
      };
      const fullAddress = [
        deliveryAddressDetail.building,
        deliveryAddressDetail.street,
        deliveryAddressDetail.area,
        deliveryAddressDetail.pincode,
      ].filter(Boolean).join(", ");
      const selectedProductIds = parsed.data.items.map((item) =>
        parseQuickOrderOptionKey(item.optionKey)?.productId ?? "",
      );
      if (selectedProductIds.some((productId) => !productId)) {
        return res.status(400).json({ message: "A selected product option is invalid." });
      }
      const productIds = [...new Set(selectedProductIds)];
      const productDocuments = await hub.Product.find({
        _id: { $in: productIds },
        isArchived: { $ne: true },
      }).lean() as any[];
      const itemsWithCatalogPrices = resolveQuickOrderItems(productDocuments, parsed.data.items);
      const stockResult = await validateCheckoutStock(hub, itemsWithCatalogPrices);
      if (!stockResult.inStock) {
        return res.status(409).json({
          code: "STOCK_UNAVAILABLE",
          message: "One or more items are no longer available in the requested quantity. Refresh and review your order.",
        });
      }

      const items = priceItemsForCityArea(itemsWithCatalogPrices, cityArea);
      const subtotal = Math.round(sumPricedItems(items) * 100) / 100;
      const deliveryCharge = Math.round(getCityAreaDeliveryCharge(cityArea) * 100) / 100;
      const total = Math.round((subtotal + deliveryCharge) * 100) / 100;
      const amountPaise = Math.round(total * 100);
      if (
        !Number.isFinite(total) ||
        total <= 0 ||
        !Number.isSafeInteger(amountPaise) ||
        amountPaise <= 0
      ) {
        return res.status(400).json({ message: "The verified checkout total is invalid." });
      }
      const schedule = applyAutomaticNextDayDelivery({
        deliveryType: "delivery",
        orderType: "normal",
        scheduleType: "standard",
      });
      const orderPayload = {
        quickOrder: true,
        source: "quickorder",
        customerName: parsed.data.customer.name,
        phone: customerPhone,
        email: customerEmail || null,
        address: fullAddress,
        deliveryAddressDetail,
        deliveryArea: cityArea.name,
        cityArea: cityArea.name,
        cityAreaCharge: 0,
        items,
        subtotal,
        discount: 0,
        deliveryCharge,
        slotCharge: 0,
        total,
        deliveryType: "delivery",
        orderType: "normal",
        scheduleType: "standard",
        deliveryDate: schedule.deliveryDate,
        nextDayOrder: schedule.nextDayOrder,
        hubDbName: String(subHub.dbName),
      };
      const clientAttemptId = `quickorder_${rawAttemptId}`;
      const payloadHash = createPaymentAttemptFingerprint(amountPaise, orderPayload);
      const PendingCheckout = getPendingCheckoutModel();
      const OrderModel = getOrderModel();
      const previousAttempt = await PendingCheckout.findOne({ clientAttemptId }).lean() as any;
      if (previousAttempt) {
        const previousOrderId = String(previousAttempt.razorpayOrderId ?? "");
        const providerOrderReady = Boolean(
          previousOrderId && !previousOrderId.startsWith("RZP_INIT_"),
        );
        const previousOrder = providerOrderReady
          ? await OrderModel.findOne({ razorpayOrderId: previousOrderId }).lean() as any
          : null;
        const reuse = evaluatePaymentAttemptReuse({
          storedPayloadHash: previousAttempt.payloadHash,
          requestedPayloadHash: payloadHash,
          providerOrderReady,
          finalizationStatus: previousAttempt.finalizationStatus,
          order: previousOrder,
        });
        if (reuse === "payload_mismatch") {
          return res.status(409).json({
            code: "CHECKOUT_CHANGED",
            message: "Checkout details changed. Start a fresh checkout.",
          });
        }
        if (reuse === "still_preparing") {
          return res.status(409).json({ message: "This checkout is still being prepared. Try again shortly." });
        }
        if (reuse === "terminal") {
          return res.status(409).json({
            code: "PAYMENT_ATTEMPT_TERMINAL",
            message: "This payment attempt has ended. Start a new checkout.",
          });
        }
        return res.json(quickOrderCheckoutResponse(
          previousOrderId,
          Number(previousAttempt.amountPaise),
          String(previousAttempt.currency ?? "INR"),
          previousAttempt.orderPayload,
        ));
      }

      const now = new Date();
      try {
        reservation = await PendingCheckout.create({
          razorpayOrderId: `RZP_INIT_${clientAttemptId}`,
          clientAttemptId,
          payloadHash,
          orderPayload,
          amountPaise,
          currency: "INR",
          finalizationStatus: "initiating",
          autoRecoveryEligible: false,
          finalizationAttempts: 0,
          createdAt: now,
          pendingPaymentExpiresAt: null,
        });
      } catch (reservationError: any) {
        if (reservationError?.code === 11000) {
          return res.status(409).json({ message: "This checkout is already being prepared. Try again shortly." });
        }
        throw reservationError;
      }

      let providerOrder: any;
      try {
        providerOrder = await razorpay.orders.create({
          amount: amountPaise,
          currency: "INR",
          receipt: `qo_${Date.now()}_${randomInt(1000, 9999)}`,
        });
        providerOrderId = String(providerOrder.id);
      } catch {
        await PendingCheckout.deleteOne({ _id: reservation._id }).catch(() => undefined);
        reservation = null;
        throw Object.assign(new Error("Could not prepare secure payment. Please try again."), {
          statusCode: 503,
        });
      }

      const persistedCheckout = await PendingCheckout.findOneAndUpdate(
        { _id: reservation._id, finalizationStatus: "initiating" },
        {
          $set: {
            razorpayOrderId: providerOrderId,
            orderPayload,
            amountPaise: Number(providerOrder.amount),
            currency: String(providerOrder.currency ?? "INR"),
            finalizationStatus: "pending",
            autoRecoveryEligible: true,
            finalizationAttempts: 0,
            finalizedOrderId: null,
            lastFinalizationError: null,
            lastHeartbeatAt: now,
            backgroundedAt: null,
            visibilitySequence: 0,
            heartbeatWatchdogCheckedAt: null,
            heartbeatWatchdogFailedAt: null,
          },
        },
        { new: true },
      );
      if (!persistedCheckout) {
        await failQuickOrderPreparation(reservation, providerOrderId, "Checkout reservation could not be saved.");
        return res.status(503).json({ message: "Could not safely prepare this payment. Please try again." });
      }

      const provisionalOrderPayload = {
        ...orderPayload,
        paymentStatus: "pending",
        paymentMode: "upi",
        paymentMethod: "upi",
        paidAmount: 0,
        dueAmount: total,
        payments: [{ mode: "upi", amount: total, reference: "" }],
        razorpayOrderId: providerOrderId,
      };
      const port = process.env.PORT || "5000";
      let provisionalResponse: Response;
      try {
        provisionalResponse = await fetch(`http://127.0.0.1:${port}/api/orders`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-FreshStockXchange-Payment-Finalizer": "1",
            "X-FreshStockXchange-Pending-Payment": "1",
          },
          body: JSON.stringify(provisionalOrderPayload),
        });
      } catch {
        await failQuickOrderPreparation(reservation, providerOrderId, "Provisional order could not be saved.");
        return res.status(503).json({ message: "Could not safely prepare this payment. Please try again." });
      }
      if (!provisionalResponse.ok) {
        const details = await provisionalResponse.json().catch(() => ({})) as any;
        await failQuickOrderPreparation(reservation, providerOrderId, "Provisional order could not be saved.");
        return res.status(provisionalResponse.status === 409 ? 409 : 503).json({
          code: details?.code,
          message: details?.message ?? "Could not safely prepare this payment. Please try again.",
        });
      }

      const provisionalOrder = await provisionalResponse.json() as any;
      const pendingPaymentExpiresAt = new Date(provisionalOrder.pendingPaymentExpiresAt);
      if (!Number.isFinite(pendingPaymentExpiresAt.getTime())) {
        await failQuickOrderPreparation(reservation, providerOrderId, "Payment expiry could not be saved.");
        return res.status(503).json({ message: "Could not safely prepare this payment. Please try again." });
      }
      const expiryUpdate = await PendingCheckout.updateOne(
        { _id: reservation._id, razorpayOrderId: providerOrderId },
        { $set: { pendingPaymentExpiresAt } },
      );
      if (!expiryUpdate.matchedCount) {
        await failQuickOrderPreparation(reservation, providerOrderId, "Payment expiry could not be saved.");
        return res.status(503).json({ message: "Could not safely prepare this payment. Please try again." });
      }

      return res.json(quickOrderCheckoutResponse(
        providerOrderId,
        Number(providerOrder.amount),
        String(providerOrder.currency ?? "INR"),
        orderPayload,
      ));
    } catch (error: any) {
      if (reservation && !providerOrderId) {
        await getPendingCheckoutModel().updateOne(
          { _id: reservation._id, finalizationStatus: "initiating" },
          {
            $set: {
              finalizationStatus: "failed",
              autoRecoveryEligible: false,
              lastFinalizationError: "Quick Order checkout preparation failed.",
            },
          },
        ).catch(() => undefined);
      }
      const statusCode = Number(error?.statusCode);
      if (statusCode === 400 || statusCode === 409 || statusCode === 503) {
        return res.status(statusCode).json({
          ...(error?.code ? { code: error.code } : {}),
          message: error?.message ?? "Checkout could not be prepared. Please try again.",
        });
      }
      console.error("[Quick Order checkout] Preparation failed:", error?.message ?? "unknown error");
      return res.status(503).json({ message: "Checkout could not be prepared. Please try again." });
    }
  });

  app.post("/api/public/quick-order/verify-payment", async (req, res) => {
    if (!razorpay) {
      return res.status(503).json({ message: "Secure payment is not configured." });
    }
    res.setHeader("Cache-Control", "no-store");
    const parsed = quickOrderPaymentVerificationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "The payment confirmation details are invalid." });
    }
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;
    const pending = await getPendingCheckoutModel()
      .findOne({ razorpayOrderId: razorpay_order_id })
      .lean() as any;
    if (!pending?.orderPayload?.quickOrder || !pending.autoRecoveryEligible) {
      return res.status(404).json({ message: "The Quick Order payment was not found." });
    }
    if (!verifyQuickOrderRazorpaySignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      process.env.RAZORPAY_KEY_SECRET ?? "",
    )) {
      return res.status(400).json({ message: "The payment signature could not be verified." });
    }

    try {
      const order = await finalizeCapturedRazorpayPayment(razorpay_order_id, razorpay_payment_id);
      if (
        order?.orderId &&
        isRazorpayOrderPaymentComplete(order.paymentStatus)
      ) {
        return res.json({
          status: "completed",
          orderId: String(order.orderId),
          total: Number(order.total ?? pending.orderPayload.total),
          deliveryDate: String(order.deliveryDate ?? pending.orderPayload.deliveryDate),
          deliveryWindow: Boolean(order.nextDayOrder || pending.orderPayload.nextDayOrder)
            ? "next_morning"
            : "within_one_hour",
        });
      }
      return res.status(202).json({
        status: "processing",
        processing: true,
        message: "Payment is verified and the order is still being finalized.",
      });
    } catch (error: any) {
      if (error?.statusCode === 400 || error?.statusCode === 409) {
        return res.status(error.statusCode).json({ message: error.message });
      }
      return res.status(202).json({
        status: "processing",
        processing: true,
        message: "Payment confirmation is still processing.",
      });
    }
  });

  app.post("/api/razorpay/finalize-order", async (req, res) => {
    if (!razorpay) return res.status(503).json({ message: "Payment service not configured" });
    const razorpayOrderId = String(req.body?.razorpayOrderId ?? "");
    const razorpayPaymentId = String(req.body?.razorpayPaymentId ?? "");
    if (!razorpayOrderId || !razorpayPaymentId) {
      return res.status(400).json({ message: "Razorpay order and payment IDs are required." });
    }
    try {
      const order = await finalizeCapturedRazorpayPayment(razorpayOrderId, razorpayPaymentId);
      return res.json(order);
    } catch (error: any) {
      console.error(`[Razorpay finalize] Failed for order ${razorpayOrderId}:`, error?.message ?? "unknown error");
      const statusCode = error?.statusCode === 400 || error?.statusCode === 409 ? error.statusCode : 503;
      return res.status(statusCode).json({
        message: error?.message || "Could not finalize payment. It will be retried.",
      });
    }
  });

  const markPendingRazorpayOrderFailed = async (
    razorpayOrderId: string,
    failedPayment?: any,
  ): Promise<{ result: "failed" | "completed" | "processing" | "expired"; order?: any }> => {
    const OrderModel = getOrderModel();
    const existingOrder = await OrderModel.findOne({ razorpayOrderId }).lean() as any;
    if (["completed", "paid"].includes(String(existingOrder?.paymentStatus))) {
      return { result: "completed", order: existingOrder };
    }
    if (existingOrder?.paymentStatus === "failed") {
      return { result: "failed", order: existingOrder };
    }
    if (!existingOrder || existingOrder.paymentStatus !== "pending") {
      return { result: "processing", order: existingOrder };
    }
    if (!canCompletePendingPayment(existingOrder)) {
      await getPendingCheckoutModel().updateOne(
        { razorpayOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
        { $set: { finalizationStatus: "expired", lastFinalizationError: "Payment window expired." } },
      );
      return { result: "expired", order: existingOrder };
    }

    const existingUpiPayment = Array.isArray(existingOrder.payments)
      ? existingOrder.payments.find((payment: any) => payment?.mode === "upi")
      : null;
    const providerAmountPaise = Number(failedPayment?.amount);
    const paymentAmount =
      Number.isFinite(providerAmountPaise) && providerAmountPaise > 0
        ? providerAmountPaise / 100
        : Number(existingUpiPayment?.amount ?? 0);
    const failedState = buildFailedRazorpayPaymentState({
      paymentAmount,
      paymentId: failedPayment?.id ? String(failedPayment.id) : null,
      existingPayments: existingOrder.payments,
    });
    const now = new Date();
    const failedOrder = await OrderModel.findOneAndUpdate(
      {
        razorpayOrderId,
        paymentStatus: "pending",
        pendingPaymentExpiresAt: { $gt: now },
      },
      {
        $set: {
          ...failedState,
          failedPaymentCleanupAt: createFailedPaymentCleanupAt(now),
          updatedAt: now,
        },
        $unset: { pendingPaymentExpiresAt: 1 },
      },
      { new: true },
    ).lean();

    if (failedOrder) {
      await getPendingCheckoutModel().updateOne(
        { razorpayOrderId },
        {
          $set: {
            heartbeatWatchdogCheckedAt: now,
            heartbeatWatchdogFailedAt: now,
            finalizationStatus: "failed",
          },
        },
      );
      return { result: "failed", order: failedOrder };
    }

    const currentOrder = await OrderModel.findOne({ razorpayOrderId }).lean() as any;
    if (["completed", "paid"].includes(String(currentOrder?.paymentStatus))) {
      return { result: "completed", order: currentOrder };
    }
    return { result: "processing", order: currentOrder };
  };

  app.post("/api/razorpay/checkout-heartbeat", async (req, res) => {
    if (!razorpay) return res.status(503).json({ message: "Payment service not configured" });
    const razorpayOrderId = String(req.body?.razorpayOrderId ?? "");
    const cancelToken = req.body?.cancelToken;
    const visibility = req.body?.visibility === "hidden" ? "hidden" : "visible";
    const hasVisibilitySequence =
      Number.isSafeInteger(req.body?.visibilitySequence) &&
      Number(req.body.visibilitySequence) >= 0;
    const visibilitySequence = hasVisibilitySequence
      ? Number(req.body.visibilitySequence)
      : null;
    if (!razorpayOrderId || typeof cancelToken !== "string") {
      return res.status(400).json({ message: "Razorpay order and cancellation token are required." });
    }

    try {
      const PendingCheckout = getPendingCheckoutModel();
      const pending = await PendingCheckout.findOne({ razorpayOrderId }).lean() as any;
      if (!pending || !isRazorpayCancelTokenValid(cancelToken, pending.cancelTokenHash)) {
        return res.status(404).json({ message: "Pending checkout was not found." });
      }

      const existingOrder = await getOrderModel().findOne({ razorpayOrderId }).lean() as any;
      if (["completed", "paid"].includes(String(existingOrder?.paymentStatus))) {
        return res.json({ result: "completed", order: { orderId: existingOrder.orderId, total: existingOrder.total, deliveryDate: existingOrder.deliveryDate } });
      }
      if (existingOrder?.paymentStatus === "failed") {
        return res.json({ result: "failed" });
      }

      if (!canCompletePendingPayment(existingOrder)) {
        await getPendingCheckoutModel().updateOne(
          { razorpayOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
          { $set: { finalizationStatus: "expired", lastFinalizationError: "Payment window expired." } },
        );
        return res.json({ result: "expired" });
      }

      const now = new Date();
      const heartbeatFilter: any = {
        razorpayOrderId,
        cancelTokenHash: pending.cancelTokenHash,
        finalizationStatus: { $in: ["pending", "retryable", "processing"] },
        heartbeatWatchdogFailedAt: null,
      };
      if (visibilitySequence !== null) {
        heartbeatFilter.$or = [
          { visibilitySequence: { $lte: visibilitySequence } },
          { visibilitySequence: { $exists: false } },
        ];
      }
      const heartbeatSet: Record<string, unknown> = {
        lastHeartbeatAt: now,
        backgroundedAt: visibility === "hidden" ? now : null,
        heartbeatWatchdogCheckedAt: null,
      };
      if (visibilitySequence !== null) {
        heartbeatSet.visibilitySequence = visibilitySequence;
      }
      const heartbeat = await PendingCheckout.findOneAndUpdate(
        heartbeatFilter,
        { $set: heartbeatSet },
        { new: true },
      ).select("_id").lean();
      return res.json({ result: heartbeat ? "active" : "inactive" });
    } catch (error: any) {
      console.error(`[Razorpay heartbeat] Could not update ${razorpayOrderId}:`, error?.message ?? "unknown error");
      return res.status(503).json({ message: "Could not update the payment heartbeat." });
    }
  });

  app.post("/api/razorpay/cancel-order", async (req, res) => {
    if (!razorpay) return res.status(503).json({ message: "Payment service not configured" });
    const razorpayOrderId = String(req.body?.razorpayOrderId ?? "");
    const cancelToken = req.body?.cancelToken;
    const reportedPaymentId = typeof req.body?.paymentId === "string"
      ? req.body.paymentId.trim()
      : "";
    const reportedFailure = req.body?.reason === "failed";
    if (!razorpayOrderId || typeof cancelToken !== "string") {
      return res.status(400).json({ message: "Razorpay order and cancellation token are required." });
    }

    try {
      const pending = await getPendingCheckoutModel().findOne({ razorpayOrderId }).lean() as any;
      if (!pending || !isRazorpayCancelTokenValid(cancelToken, pending.cancelTokenHash)) {
        return res.status(404).json({ message: "Pending checkout was not found." });
      }

      const existingOrder = await getOrderModel().findOne({ razorpayOrderId }).lean() as any;
      if (["completed", "paid"].includes(String(existingOrder?.paymentStatus))) {
        return res.json({ result: "completed", order: existingOrder });
      }
      if (existingOrder?.paymentStatus === "failed") {
        return res.json({ result: "failed", deleted: false });
      }
      if (!canCompletePendingPayment(existingOrder)) {
        await getPendingCheckoutModel().updateOne(
          { razorpayOrderId, finalizationStatus: { $in: ["pending", "retryable", "processing"] } },
          { $set: { finalizationStatus: "expired", lastFinalizationError: "Payment window expired." } },
        );
        return res.json({ result: "expired", deleted: false });
      }

      const payments = await (razorpay as any).orders.fetchPayments(razorpayOrderId);
      let reportedPayment: any = null;
      if (reportedPaymentId) {
        try {
          reportedPayment = await (razorpay as any).payments.fetch(reportedPaymentId);
        } catch (paymentFetchError) {
          if (!reportedFailure) throw paymentFetchError;
          console.warn(`[Razorpay cancel] Could not fetch reported failed payment ${reportedPaymentId}; checking the order payment list.`);
        }
      }
      if (reportedPayment && String(reportedPayment.order_id) !== razorpayOrderId) {
        return res.status(400).json({ message: "Payment does not belong to this checkout." });
      }
      const captured =
        (payments.items ?? []).find((payment: any) => payment.status === "captured") ??
        (reportedPayment?.status === "captured" ? reportedPayment : null);
      if (captured?.id) {
        const finalizedOrder = await finalizeCapturedRazorpayPayment(
          razorpayOrderId,
          String(captured.id),
        );
        return res.json({ result: "completed", order: finalizedOrder });
      }

      const failedPayments = (payments.items ?? [])
        .filter((payment: any) => isDefinitiveProviderFailure(payment.status))
        .sort((a: any, b: any) => Number(b.created_at ?? 0) - Number(a.created_at ?? 0));
      const failedPayment =
        isDefinitiveProviderFailure(reportedPayment?.status)
          ? reportedPayment
          : failedPayments[0];
      if (!failedPayment) {
        // A closed modal or a delayed provider response is not a definitive
        // payment failure. Leave the order pending until its server expiry.
        return res.json({ result: "processing", deleted: false });
      }
      const failure = await markPendingRazorpayOrderFailed(
        razorpayOrderId,
        failedPayment,
      );
      return res.json({ ...failure, deleted: false });
    } catch (error: any) {
      console.error(`[Razorpay cancel] Could not safely cancel ${razorpayOrderId}:`, error?.message ?? "unknown error");
      return res.status(503).json({
        message: "Could not verify the payment state. The pending order will expire automatically.",
      });
    }
  });

  // ── Razorpay webhook ──────────────────────────────────────────────────────────
  // Safety net: if the browser closes after Razorpay captures the payment but
  // before the client-side handler can call /api/orders, this webhook creates
  // the Fresh Stock Xchange order server-side so no paid order is ever lost.
  //
  // Setup: Razorpay Dashboard → Settings → Webhooks → add your domain's
  //   POST /api/webhooks/razorpay URL, select "payment.captured", and copy
  //   the generated secret into the RAZORPAY_WEBHOOK_SECRET env var.
  app.post("/api/webhooks/razorpay", async (req, res) => {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error("[Razorpay webhook] RAZORPAY_WEBHOOK_SECRET not configured — webhook disabled");
      return res.status(500).json({ message: "Webhook not configured" });
    }

    // Verify HMAC-SHA256 signature using the raw body captured by express.json verify()
    const rawBody = (req as any).rawBody as Buffer | undefined;
    const signature = req.headers["x-razorpay-signature"] as string | undefined;
    if (!rawBody || !signature) {
      return res.status(400).json({ message: "Missing body or signature" });
    }
    const expectedSig = createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");
    if (expectedSig !== signature) {
      console.warn("[Razorpay webhook] Signature mismatch — possible spoofed request");
      return res.status(400).json({ message: "Invalid signature" });
    }

    const event = req.body;
    if (event.event !== "payment.captured") {
      return res.status(200).json({ message: "Event ignored" });
    }
    const payment = event.payload?.payment?.entity;
    if (!payment?.id || !payment?.order_id) {
      return res.status(400).json({ message: "Invalid payment payload" });
    }

    try {
      await finalizeCapturedRazorpayPayment(String(payment.order_id), String(payment.id));
      return res.status(200).json({ message: "OK" });
    } catch (error: any) {
      console.error(
        `[Razorpay webhook] Finalization failed for order ${payment.order_id}:`,
        error?.message ?? "unknown error",
      );
      if (error?.statusCode === 400 || error?.statusCode === 409) {
        return res.status(200).json({ message: "Payment requires manual review" });
      }
      return res.status(503).json({ message: "Order finalization will be retried" });
    }
  });

  if (razorpay) {
    let heartbeatWatchdogRunning = false;
    const staleHeartbeatFilter = (staleBefore: Date) => ({
      $or: [
        { lastHeartbeatAt: { $lte: staleBefore } },
        { $and: [{ lastHeartbeatAt: null }, { createdAt: { $lte: staleBefore } }] },
      ],
    });
    const reconcileAbandonedCheckouts = async () => {
      if (heartbeatWatchdogRunning) return;
      heartbeatWatchdogRunning = true;
      try {
        const PendingCheckout = getPendingCheckoutModel();
        const now = new Date();
        const staleBefore = new Date(now.getTime() - RAZORPAY_HEARTBEAT_STALE_MS);
        const recheckBefore = new Date(now.getTime() - RAZORPAY_HEARTBEAT_RECHECK_MS);
        const candidates = await PendingCheckout.find({
          createdAt: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
          pendingPaymentExpiresAt: { $gt: now },
          autoRecoveryEligible: true,
          finalizationStatus: { $in: ["pending", "retryable"] },
          heartbeatWatchdogFailedAt: null,
          $and: [
            staleHeartbeatFilter(staleBefore),
            {
              $or: [
                { heartbeatWatchdogCheckedAt: null },
                { heartbeatWatchdogCheckedAt: { $lte: recheckBefore } },
              ],
            },
          ],
        }).sort({ lastHeartbeatAt: 1, createdAt: 1 }).limit(25).lean() as any[];

        for (const candidate of candidates) {
          try {
            const checkedAt = new Date();
            const staleAtCheck = new Date(checkedAt.getTime() - RAZORPAY_HEARTBEAT_STALE_MS);
            const recheckAtCheck = new Date(checkedAt.getTime() - RAZORPAY_HEARTBEAT_RECHECK_MS);
            const checkout = await PendingCheckout.findOneAndUpdate(
              {
                _id: candidate._id,
                autoRecoveryEligible: true,
                finalizationStatus: { $in: ["pending", "retryable"] },
                heartbeatWatchdogFailedAt: null,
                $and: [
                  staleHeartbeatFilter(staleAtCheck),
                  {
                    $or: [
                      { heartbeatWatchdogCheckedAt: null },
                      { heartbeatWatchdogCheckedAt: { $lte: recheckAtCheck } },
                    ],
                  },
                ],
              },
              { $set: { heartbeatWatchdogCheckedAt: checkedAt } },
              { new: true },
            ).select("razorpayOrderId lastHeartbeatAt backgroundedAt createdAt").lean() as any;
            if (
              !checkout ||
              !isRazorpayHeartbeatStale({
                lastHeartbeatAt: checkout.lastHeartbeatAt,
                createdAt: checkout.createdAt,
                nowMs: Date.now(),
                staleAfterMs: RAZORPAY_HEARTBEAT_STALE_MS,
              })
            ) {
              continue;
            }

            const payments = await (razorpay as any).orders.fetchPayments(checkout.razorpayOrderId);
            const captured = (payments.items ?? []).find((payment: any) => payment.status === "captured");
            if (captured?.id) {
              await finalizeCapturedRazorpayPayment(
                String(checkout.razorpayOrderId),
                String(captured.id),
              );
              continue;
            }

            const failedPayments = (payments.items ?? [])
        .filter((payment: any) => isDefinitiveProviderFailure(payment.status))
              .sort((a: any, b: any) => Number(b.created_at ?? 0) - Number(a.created_at ?? 0));
            if (failedPayments.length === 0) {
              // Absence of a capture or failure is not a definitive result.
              // Keep the order pending until its server-generated expiry.
              continue;
            }
            const failure = await markPendingRazorpayOrderFailed(
              String(checkout.razorpayOrderId),
              failedPayments[0],
            );
            if (failure.result === "failed") {
              console.info(
                `[Razorpay heartbeat] Marked abandoned checkout ${checkout.razorpayOrderId} failed.`,
              );
            }
          } catch (error: any) {
            console.error(
              `[Razorpay heartbeat] Watchdog check failed for ${candidate.razorpayOrderId}:`,
              error?.message ?? "unknown error",
            );
          }
        }
      } catch (error) {
        console.error("[Razorpay heartbeat] Pending checkout scan failed:", error);
      } finally {
        heartbeatWatchdogRunning = false;
      }
    };

    const heartbeatWatchdogTimer = setInterval(() => {
      void reconcileAbandonedCheckouts();
    }, RAZORPAY_HEARTBEAT_WATCHDOG_INTERVAL_MS);
    heartbeatWatchdogTimer.unref?.();
    void reconcileAbandonedCheckouts();
  }

  if (razorpay && process.env.NODE_ENV === "production") {
    let reconciliationRunning = false;
    const reconcilePendingCheckouts = async () => {
      if (reconciliationRunning) return;
      reconciliationRunning = true;
      try {
        const PendingCheckout = getPendingCheckoutModel();
        const now = new Date();
        const retryBefore = new Date(now.getTime() - 5 * 60 * 1000);
        const staleLockBefore = new Date(now.getTime() - 2 * 60 * 1000);
        const pendingCheckouts = await PendingCheckout.find({
          createdAt: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
          pendingPaymentExpiresAt: { $gt: now },
          autoRecoveryEligible: true,
          finalizationStatus: { $in: ["pending", "retryable", "processing"] },
          $and: [
            {
              $or: [
                { finalizationStatus: { $ne: "processing" } },
                { finalizationLockAt: { $lte: staleLockBefore } },
                { finalizationLockAt: null },
              ],
            },
            {
              $or: [
                { reconciliationCheckedAt: null },
                { reconciliationCheckedAt: { $lte: retryBefore } },
              ],
            },
          ],
        }).sort({ createdAt: 1 }).limit(20).lean() as any[];

        for (const pending of pendingCheckouts) {
          await PendingCheckout.updateOne(
            { _id: pending._id },
            { $set: { reconciliationCheckedAt: new Date() } },
          );
          try {
            const payments = await (razorpay as any).orders.fetchPayments(pending.razorpayOrderId);
            const captured = (payments.items ?? []).find((item: any) => item.status === "captured");
            if (captured?.id) {
              await finalizeCapturedRazorpayPayment(
                String(pending.razorpayOrderId),
                String(captured.id),
              );
            }
          } catch (error: any) {
            console.error(
              `[Razorpay reconcile] Retry failed for order ${pending.razorpayOrderId}:`,
              error?.message ?? "unknown error",
            );
          }
        }
      } catch (error) {
        console.error("[Razorpay reconcile] Pending checkout scan failed:", error);
      } finally {
        reconciliationRunning = false;
      }
    };
    const reconciliationTimer = setInterval(() => {
      void reconcilePendingCheckouts();
    }, 5 * 60 * 1000);
    reconciliationTimer.unref?.();
  }

  // Mobile UPI return: check if a Razorpay order has been paid (verifies server-side)
  app.get("/api/razorpay/order-status/:orderId", async (req, res) => {
    if (!razorpay) return res.status(503).json({ message: "Payment service not configured" });
    try {
      const { orderId } = req.params;
      const payments = await razorpay.orders.fetchPayments(orderId) as any;
      const captured = (payments.items ?? []).find(
        (p: any) => p.status === "captured"
      );
      if (captured) {
        const secret = process.env.RAZORPAY_KEY_SECRET!;
        const signature = createHmac("sha256", secret)
          .update(`${orderId}|${captured.id}`)
          .digest("hex");
        return res.json({ paid: true, paymentId: captured.id, signature });
      }
      return res.json({ paid: false });
    } catch (err) {
      console.error("[Razorpay] order-status error:", err);
      return res.status(500).json({ paid: false, message: "Failed to fetch order status" });
    }
  });

  app.post("/api/razorpay/verify-payment", async (req, res) => {
    if (!razorpay) return res.status(503).json({ message: "Payment service not configured" });
    try {
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return res.status(400).json({ verified: false, message: "Missing fields" });
      }
      const secret = process.env.RAZORPAY_KEY_SECRET!;
      const generated = createHmac("sha256", secret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest("hex");
      if (generated !== razorpay_signature) {
        return res.status(400).json({ verified: false, message: "Signature mismatch" });
      }
      const payment = await fetchVerifiedRazorpayPayment(razorpay_order_id, razorpay_payment_id);
      if (!payment) {
        return res.status(400).json({ verified: false, message: "Razorpay payment is not captured" });
      }
      return res.json({ verified: true });
    } catch (err) {
      console.error("[Razorpay] verify error:", err);
      return res.status(500).json({ message: "Verification error" });
    }
  });

  // Customer audio uploads are size-capped and stored outside the order document.
  app.post("/api/order-voice-notes", async (req: any, res) => {
    const mimeType = normalizeVoiceNoteMimeType(req.headers["content-type"]);
    if (!mimeType) {
      return res.status(415).json({ message: "This browser’s audio format is not supported." });
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return;
      totalBytes += chunk.length;
      if (totalBytes > ORDER_VOICE_NOTE_MAX_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        res.status(413).json({ message: "The voice recording must be 4 MB or smaller." });
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", async () => {
      if (tooLarge) return;
      try {
        const saved = await saveOrderVoiceNote(Buffer.concat(chunks), mimeType);
        res.status(201).json({ voiceNoteId: saved.id });
      } catch (error: any) {
        res.status(400).json({ message: error?.message || "Could not save the voice recording." });
      }
    });
    req.on("error", () => {
      if (!res.headersSent) res.status(500).json({ message: "Voice recording upload failed." });
    });
  });

  app.get("/api/order-voice-notes/:id", async (req: any, res) => {
    const id = String(req.params.id ?? "");
    const isAdmin = req.isAuthenticated();
    const customerPhone = String(req.session?.customerPhone ?? "").trim();
    if (!isAdmin && !customerPhone) {
      return res.status(401).json({ message: "Not logged in" });
    }

    let orderQuery: Record<string, any> = { voiceNoteId: id };
    if (!isAdmin) {
      const customer = await CustomerDbModel.findOne({ phone: customerPhone }).select("_id").lean() as any;
      orderQuery = buildCustomerVoiceNoteOrderQuery(
        customerPhone,
        customer?._id?.toString() ?? null,
        id,
      );
    }

    const isAttachedToOrder = await getOrderModel().exists(orderQuery);
    if (!isAttachedToOrder) return res.status(404).end();
    const voiceNote = await getOrderVoiceNote(id);
    if (!voiceNote) return res.status(404).end();

    res.setHeader("Content-Type", voiceNote.mimeType);
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(voiceNote.filePath, (error) => {
      if (error && !res.headersSent) res.status(500).end();
    });
  });

  // Orders routes
  app.post(api.orders.create.path, async (req, res) => {
    try {
      const parsedInput = api.orders.create.input.parse(req.body);
      if (parsedInput.voiceNoteId && !(await getOrderVoiceNote(parsedInput.voiceNoteId))) {
        return res.status(400).json({ message: "The voice note could not be found. Please record it again." });
      }
      const localAddress = req.socket.remoteAddress ?? "";
      const isLocalRequest =
        localAddress === "127.0.0.1" ||
        localAddress === "::1" ||
        localAddress === "::ffff:127.0.0.1";
      const isInternalPaymentFinalizer =
    req.headers["x-freshstockxchange-payment-finalizer"] === "1" && isLocalRequest;
      const isInternalPhonePeFinalizer =
        req.headers["x-freshstockxchange-phonepe-finalizer"] === "1" && isInternalPaymentFinalizer;
      const isPendingPhonePeCreation =
    req.headers["x-freshstockxchange-pending-phonepe"] === "1" && isInternalPaymentFinalizer;
      const isPaidWebhookRecovery =
    req.headers["x-freshstockxchange-paid-recovery"] === "1" &&
        isInternalPaymentFinalizer;
      const isPendingRazorpayCreation =
    req.headers["x-freshstockxchange-pending-payment"] === "1" &&
        isInternalPaymentFinalizer;
      const isPendingOnlinePaymentCreation =
        isPendingRazorpayCreation || isPendingPhonePeCreation;
      const isQuickOrderFinalizer =
        isInternalPaymentFinalizer &&
        parsedInput.source === "quickorder" &&
        Boolean(parsedInput.razorpayOrderId);
      // Payment initiation already stored the authoritative delivery date.
      // Trusted finalizers reuse it rather than recalculating after callbacks
      // or retries cross 5 PM or midnight in India.
      let input = isInternalPaymentFinalizer
        ? parsedInput
        : applyAutomaticNextDayDelivery(parsedInput);
      const sessionCustomerPhone =
        String(req.session?.customerPhone ?? "").replace(/\D/g, "").slice(-10) || null;
      if (!isInternalPaymentFinalizer) {
        if (!sessionCustomerPhone && !TEMPORARY_GUEST_CHECKOUT_ENABLED) {
          return res.status(401).json({ message: "Please sign in before placing an order." });
        }
        const account = sessionCustomerPhone
          ? await CustomerDbModel.findOne({ phone: sessionCustomerPhone }).select("_id email").lean() as any
          : null;
        // Never trust a browser-supplied customerId. A guest order remains
        // unlinked, while a signed-in order is linked to the session account.
        input = {
          ...input,
          customerId: account?._id?.toString() ?? null,
          email: account?.email ?? null,
          ...(!sessionCustomerPhone
            ? {
                payments: [],
                paymentStatus: "unpaid",
                paidAmount: 0,
                dueAmount: undefined,
                paymentMode: input.paymentMode === "wallet" ? "cash" : input.paymentMode,
              }
            : {}),
        };
      }
      if (!/^[6-9]\d{9}$/.test(String(input.phone ?? "").replace(/\D/g, "").slice(-10))) {
        return res.status(400).json({ message: "Enter a valid 10-digit delivery phone number." });
      }
      if (input.orderType === "preorder" && !input.hubDbName) {
        return res.status(400).json({ message: "Please select a delivery hub for this preorder." });
      }
      if (!input.hubDbName && (input.items as any[]).some((item) => item?.offerId != null || item?.offerSectionId != null)) {
        return res.status(400).json({ message: "Please select a valid delivery hub for Offer|Bulk products." });
      }
      if (input.hubDbName) {
        const modeHub = await getCheckoutHubModels(input.hubDbName);
        if (!modeHub) {
          return res.status(400).json({ message: "Please select a valid delivery hub." });
        }
        const orderModeError = await validateStorefrontOrderMode(modeHub, input);
        if (orderModeError) return res.status(400).json({ message: orderModeError });
        if (!isInternalPaymentFinalizer) {
          try {
            input = {
              ...input,
              items: await prepareOfferBulkItems(modeHub, input.items ?? []),
            };
          } catch (offerPricingError: any) {
            return res.status(offerPricingError?.statusCode ?? 400).json({
              message: offerPricingError?.message ?? "Could not verify Offer|Bulk items.",
            });
          }
        }
      }
      if (!isInternalPaymentFinalizer) {
        try {
          input = {
            ...input,
            items: await validateOrderAddOns(input.hubDbName, input.items as any[]),
          };
        } catch (addOnError: any) {
          return res.status(addOnError?.statusCode ?? 502).json({
            message: addOnError?.message ?? "Could not verify the selected add-ons.",
          });
        }
      }
      const shouldValidateCuttingMethods = !isInternalPaymentFinalizer || isPendingOnlinePaymentCreation;
      if (shouldValidateCuttingMethods && (input.items as any[]).length > 0) {
        try {
          const cuttingHub = await getCheckoutHubModels(input.hubDbName);
          if (!cuttingHub) {
            return res.status(400).json({ message: "Please select a valid delivery location to verify cutting choices." });
          }
          const cuttingMethodsError = await validateCuttingMethodsForHub(cuttingHub, input.items as any[]);
          if (cuttingMethodsError) {
            return res.status(400).json({ message: cuttingMethodsError });
          }
          if (!isInternalPaymentFinalizer) {
            const itemDetails = await resolveOrderItemDetailsForHub(
              cuttingHub,
              input.items as any[],
              input.orderType === "preorder",
            );
            if (itemDetails.error) {
              return res.status(400).json({ message: itemDetails.error });
            }
            input = { ...input, items: itemDetails.items };
          }
        } catch (cuttingValidationError) {
          console.error("[Order item details] Catalog validation failed.");
          return res.status(503).json({ message: "Could not verify product options. Please try again." });
        }
      }
      if (
        !isInternalPaymentFinalizer &&
        (input.deliveryType ?? "delivery") !== "delivery" &&
        (input.items as any[]).some((item) => item?.offerId != null || item?.offerSectionId != null)
      ) {
        input = {
          ...input,
          subtotal: sumPricedItems(input.items as any[]),
        };
      }
      if (!isInternalPaymentFinalizer && (input.deliveryType ?? "delivery") === "delivery") {
        const hub = await getCheckoutHubModels(input.hubDbName);
        if (!hub) {
          return res.status(400).json({ message: "Please select a valid delivery hub." });
        }
        input = await priceDeliveryOrderForCityArea(input, hub);
        const coupon = await calculateCouponDiscount(
          input,
          hub,
          Number(input.subtotal),
          isInternalPaymentFinalizer
            ? String(input.phone ?? "").replace(/\D/g, "").slice(-10) || null
            : sessionCustomerPhone,
        );
        const slotCharge = await getInstantSlotCharge(input, hub);
        const deliveryCharge = Number(input.deliveryCharge ?? 0);
        const total = Number(input.subtotal) - coupon.discount + deliveryCharge + slotCharge;
        input = {
          ...input,
          couponCode: coupon.code,
          discount: coupon.discount,
          discountAmount: coupon.discount,
          slotCharge,
          deliveryCharge,
          total,
        };
      }
      const requestUpiReference =
        (input.payments ?? []).find((payment: any) => payment.mode === "upi" && payment.reference)?.reference ?? null;
      const phonepeOrderId = input.phonepeOrderId ? String(input.phonepeOrderId) : null;

      // All Razorpay order writes must pass through the serialized finalizer.
      if (input.razorpayOrderId && phonepeOrderId) {
        return res.status(400).json({ message: "Choose one payment provider for this order." });
      }
      if (phonepeOrderId && !isInternalPhonePeFinalizer && !isPendingPhonePeCreation) {
        return res.status(403).json({ message: "PhonePe orders must use the payment finalization endpoint." });
      }
      if (
        (input.razorpayOrderId || (requestUpiReference && !phonepeOrderId)) &&
        !isInternalPaymentFinalizer
      ) {
        return res.status(403).json({ message: "Razorpay orders must use the payment finalization endpoint." });
      }

      if (isPendingOnlinePaymentCreation) {
        const hasOnlyOneProvider = Boolean(input.razorpayOrderId) !== Boolean(phonepeOrderId);
        if (!hasOnlyOneProvider || input.paymentStatus !== "pending" || requestUpiReference) {
          return res.status(400).json({ message: "Incomplete pending online order details." });
        }
        const pendingCheckout = input.razorpayOrderId
          ? await getPendingCheckoutModel().findOne({
              razorpayOrderId: input.razorpayOrderId,
              finalizationStatus: "pending",
              autoRecoveryEligible: true,
            }).select("_id").lean()
          : await getPhonePePendingCheckoutModel().findOne({
              phonepeOrderId,
              finalizationStatus: "pending",
            }).select("_id").lean();
        if (!pendingCheckout) {
          return res.status(404).json({ message: "The pending payment record was not found." });
        }
      }

      let verifiedRazorpayPayment: Awaited<ReturnType<typeof fetchVerifiedRazorpayPayment>> | null = null;
      let verifiedPhonePePayment: {
        merchantOrderId: string;
        transactionId: string;
        amountPaise: number;
        amount: number;
        currency: string;
      } | null = null;
      let inventoryReviewRequired = isPaidWebhookRecovery;
      if (phonepeOrderId && !isPendingPhonePeCreation) {
        if (!isInternalPhonePeFinalizer || !requestUpiReference) {
          return res.status(400).json({ message: "Incomplete PhonePe payment details." });
        }
        const pendingPhonePe = await getPhonePePendingCheckoutModel()
          .findOne({ phonepeOrderId })
          .lean() as any;
        if (!pendingPhonePe) {
          return res.status(404).json({ message: "PhonePe checkout recovery data was not found." });
        }
        try {
          const verification = await verifyPhonePePayment(phonepeOrderId, pendingPhonePe);
          if (!verification.payment) {
            return res.status(400).json({ message: "PhonePe payment is not completed." });
          }
          if (String(requestUpiReference) !== verification.payment.transactionId) {
            return res.status(400).json({ message: "PhonePe transaction reference does not match." });
          }
          verifiedPhonePePayment = verification.payment;
        } catch (paymentErr: any) {
          if (paymentErr?.statusCode === 409) {
            return res.status(409).json({ message: paymentErr.message });
          }
          console.error("[PhonePe] Payment verification lookup failed.");
          return res.status(502).json({ message: "Could not verify PhonePe payment." });
        }
      }
      if (!phonepeOrderId && (input.razorpayOrderId || requestUpiReference)) {
        if (isPendingRazorpayCreation) {
          // The internal create-order route is writing the provisional record
          // before the customer can reach Razorpay; there is no payment ID yet.
        } else if (!input.razorpayOrderId || !requestUpiReference) {
          return res.status(400).json({ message: "Incomplete Razorpay payment details" });
        } else {
          try {
            verifiedRazorpayPayment = await fetchVerifiedRazorpayPayment(
              input.razorpayOrderId,
              requestUpiReference,
            );
          } catch (paymentErr) {
            console.error("[Razorpay] Payment verification lookup failed:", paymentErr);
            return res.status(502).json({ message: "Could not verify Razorpay payment" });
          }
          if (!verifiedRazorpayPayment) {
            return res.status(400).json({ message: "Razorpay payment is not captured" });
          }
        }
      }
      if (isPendingRazorpayCreation && input.razorpayOrderId) {
        const existingPendingOrder = await getOrderModel()
          .findOne({ razorpayOrderId: input.razorpayOrderId })
          .lean() as any;
        if (existingPendingOrder) {
          if (!canCompletePendingPayment(existingPendingOrder)) {
            return res.status(409).json({ message: "This Razorpay order is no longer pending." });
          }
          return res.status(200).json({
            ...existingPendingOrder,
            id: String(existingPendingOrder._id),
            pendingPaymentExpiresAt: existingPendingOrder.pendingPaymentExpiresAt,
          });
        }
      }
      let pendingExistingOrderId: string | null = null;
      if (phonepeOrderId) {
        const alreadySaved = await getOrderModel().findOne({ phonepeOrderId }).lean() as any;
        if (alreadySaved) {
          if (isPendingPhonePeCreation) {
            if (!canCompletePendingPayment(alreadySaved)) {
              return res.status(409).json({ message: "This PhonePe order is no longer pending." });
            }
            return res.status(200).json({
              ...alreadySaved,
              id: String(alreadySaved._id),
              pendingPaymentExpiresAt: alreadySaved.pendingPaymentExpiresAt,
            });
          }
          if (["paid", "completed"].includes(String(alreadySaved.paymentStatus))) {
            return res.status(200).json({ ...alreadySaved, id: String(alreadySaved._id) });
          }
          if (!canCompletePendingPayment(alreadySaved)) {
            return res.status(409).json({ message: "This PhonePe order is no longer pending." });
          }
          pendingExistingOrderId = String(alreadySaved._id);
        }
      }
      const runPrePaymentGuards = shouldValidatePrePaymentGuards(
        !!verifiedRazorpayPayment || !!verifiedPhonePePayment,
      );

      // Preorder dates are product eligibility metadata, not a client-trusted
      // calendar choice. Re-read the current products and validate the one
      // shared delivery date before payment capture or order persistence.
      if (input.orderType === "preorder" && runPrePaymentGuards) {
        const dateText = input.deliveryDate;
        if (!dateText || !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
          return res.status(400).json({ message: "Please choose a valid preorder delivery date." });
        }
        const parsedDate = new Date(`${dateText}T00:00:00Z`);
        if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dateText) {
          return res.status(400).json({ message: "Please choose a valid preorder delivery date." });
        }
        const todayKey = getIndiaDateKey();
        const tomorrowKey = addDaysToDateKey(todayKey, 1);
        if (dateText < tomorrowKey) {
          return res.status(400).json({ message: "Preorder delivery must be from tomorrow onward." });
        }

        const hub = input.hubDbName ? await getHubModels(input.hubDbName) : null;
        if (!hub) return res.status(400).json({ message: "No hub selected for preorder validation." });
        const orderModeError = await validateStorefrontOrderMode(hub, input);
        if (orderModeError) return res.status(400).json({ message: orderModeError });
          if (input.timeslotId) {
            const productIds = (input.items as any[]).map((item) => String(item.productId));
            const combos = await hub.Combo.find({ _id: { $in: productIds } })
              .select("_id includes.productId")
              .lean() as any[];
            const includedIds = combos.flatMap((combo) =>
              (combo.includes ?? []).map((include: any) => String(include.productId)),
            );
            const products = await hub.Product.find({
              _id: { $in: [...productIds, ...includedIds] },
            }).select("_id name preorderAvailability").lean() as any[];
            const weekday = String(parsedDate.getUTCDay());
            const selectedSlot = await hub.Timeslot.findById(input.timeslotId)
              .select("_id isActive").lean() as any;
            if (!selectedSlot || selectedSlot.isActive === false) {
              return res.status(400).json({ message: "This preorder time slot is no longer available." });
            }
            const invalidProduct = products.find((product) => {
              const rules = normalizePreorderAvailability(product.preorderAvailability);
              const allowed = rules.timeslotIdsByWeekday?.[weekday];
              return allowed !== undefined && !allowed.includes(String(input.timeslotId));
            });
            if (invalidProduct) {
              return res.status(400).json({
                message: `"${invalidProduct.name}" is not available in the selected time slot.`,
              });
            }
          }
      }

      // ── Pre-flight: payment-reference idempotency check ──────────────────────
      // Client-side, two things can race and both call this endpoint for the SAME
      // Razorpay payment: the checkout modal's own `handler` callback, and the
      // `visibilitychange` UPI-resume poll (both fire when the user returns from
      // paying in GPay/PhonePe/etc.). If a request arrives whose UPI payment
      // reference already exists on another order, treat it as a duplicate
      // submission and return the existing order instead of creating a new one —
      // this is the server-side safety net in case the client-side guard is ever
      // bypassed (double network retry, multiple tabs, etc.).
      const upiReference = phonepeOrderId
        ? null
        : (input.payments ?? []).find((p: any) => p.mode === "upi" && p.reference)?.reference;
      if (upiReference) {
        const existing = await getOrderModel().findOne({
          $or: [
            { "payments.reference": upiReference },
            { upiTransactionId: upiReference },
            ...(input.razorpayOrderId
              ? [{ razorpayOrderId: input.razorpayOrderId }]
              : []),
          ],
        }).lean() as any;
        if (existing) {
          if (!input.razorpayOrderId) {
            return res.status(400).json({ message: "Razorpay order ID is required" });
          }
          const verifiedPayment = verifiedRazorpayPayment;
          if (!verifiedPayment) {
            return res.status(400).json({ message: "Razorpay payment is not captured" });
          }

          if (isFtwStorefrontOrder(existing)) {
            if (canCompletePendingPayment(existing)) {
              pendingExistingOrderId = String(existing._id);
            } else {
              if (existing.paymentStatus === "failed" || existing.paymentStatus === "pending") {
                return res.status(409).json({ message: "This payment order is no longer pending." });
              }
              const paymentState = buildSuccessfulRazorpayPaymentState({
                total: Number(existing.total ?? verifiedPayment.amount),
                paymentAmount: verifiedPayment.amount,
                paymentId: verifiedPayment.id,
                existingPayments: existing.payments,
              });
              const repaired = await getOrderModel().findByIdAndUpdate(
                existing._id,
                {
                  $set: {
                    ...paymentState,
                    razorpayOrderId: verifiedPayment.orderId,
                    updatedAt: new Date(),
                  },
                  $unset: { pendingPaymentExpiresAt: 1 },
                },
                { new: true },
              ).lean();
              console.log(`[order:dedupe] Repaired FTW payment metadata for ${verifiedPayment.id}`);
              return res.status(200).json({ ...repaired, id: String(existing._id) });
            }
          }

          console.warn(`[order:dedupe] Duplicate order-create request for razorpay reference=${upiReference} — returning existing order ${existing.orderId ?? existing._id}`);
          return res.status(200).json({ ...existing, id: String(existing._id) });
        }
      }
      if ((verifiedRazorpayPayment || verifiedPhonePePayment) && !pendingExistingOrderId) {
        return res.status(409).json({
          message: "The pending online order was not found. A payment cannot create or reopen an order.",
        });
      }

      // Validate the selected slot against the requested calendar date on the
      // server as well as in the checkout UI. This prevents a stale tab or a
      // handcrafted request from ordering on a weekday that the admin disabled.
      if (runPrePaymentGuards && input.timeslotId && input.hubDbName && input.scheduleType !== "instant") {
        try {
          const slotError = await validateTimeslotBeforeCheckout({
            hubDbName: input.hubDbName,
            timeslotId: input.timeslotId,
            deliveryDate: input.deliveryDate,
            scheduleType: input.scheduleType,
          });
          if (slotError) return res.status(400).json({ message: slotError });
        } catch (timeslotValidationErr) {
          console.error("[Timeslot] Validation error:", timeslotValidationErr);
          return res.status(400).json({ message: "Could not validate the selected delivery slot." });
        }
      }

      // ── Pre-flight: coupon usage check (runs BEFORE inventory is touched) ───
      if (runPrePaymentGuards && input.hubDbName && input.couponCode) {
        try {
          const hub = await getHubModels(input.hubDbName);
          const code = String(input.couponCode).trim().toUpperCase();
          const coupon = await hub.Coupon.findOne({ code, isActive: true }).lean() as any;
          if (coupon && coupon.maxUsage != null && Number(coupon.maxUsage) > 0) {
            const couponId = String(coupon._id);
            const phone = String(input.phone ?? "");
            if (phone) {
              const custDoc = await CustomerDbModel.findOne(
                { phone },
                { activeCoupons: 1, usedCoupons: 1 }
              ).lean() as any;
              const activeEntry = (custDoc?.activeCoupons ?? []).find(
                (ac: any) => String(ac.couponId) === couponId
              );
              const activeCount = activeEntry
                ? (activeEntry.usedCount != null ? Number(activeEntry.usedCount) : 1)
                : 0;
              const historicalCount = (custDoc?.usedCoupons ?? []).filter(
                (uc: any) => String(uc.couponId) === couponId
              ).length;
              if (activeCount + historicalCount >= Number(coupon.maxUsage)) {
                return res.status(400).json({ message: "CouponUsageLimitReached" });
              }
            }
          }
        } catch (couponPreflightErr) {
          console.error("Coupon pre-flight check error:", couponPreflightErr);
          return res.status(500).json({ message: "Could not verify coupon. Please try again." });
        }
      }

      // The Admin panel owns inventory deduction. Validate current stock here,
      // but never decrement quantity or batches while punching a storefront order.
      if (input.hubDbName && input.orderType !== "preorder" && !isPaidWebhookRecovery) {
        const inventoryHub = await getHubModels(input.hubDbName);
        const stockResult = await validateCheckoutStock(inventoryHub, input.items);
        if (!stockResult.inStock) {
          if (verifiedRazorpayPayment || verifiedPhonePePayment) {
            // Payment is already captured: retain the order for Admin to review
            // and perform the inventory deduction rather than discarding a paid order.
            inventoryReviewRequired = true;
            console.warn(
              "[Inventory] Persisting captured Razorpay order for Admin review; stock changed before order save.",
            );
          } else {
            const names = stockResult.unavailableItems.map((item: any) => item.name).join(", ");
            return res.status(409).json({
              code: "STOCK_UNAVAILABLE",
              message: names
                ? `${names} ${stockResult.unavailableItems.length === 1 ? "is" : "are"} no longer available in the requested quantity.`
                : "One or more items are no longer available in the requested quantity.",
            });
          }
        }
      }

      // Resolve coupon details and hub identity before persisting
      let resolvedCoupon: any = null;
      let resolvedSuperHubId: string | null = null;
      let resolvedSuperHubName: string | null = null;
      let resolvedSubHubId: string | null = null;
      let resolvedSubHubName: string | null = null;

      if (input.hubDbName) {
        try {
          const subHub = await SubHubModel.findOne({ dbName: input.hubDbName }).lean() as any;
          if (subHub) {
            resolvedSubHubId = subHub._id.toString();
            resolvedSubHubName = subHub.name;
            resolvedSuperHubId = subHub.superHubId?.toString() ?? null;
            // Look up SuperHub name
            if (subHub.superHubId) {
              try {
                const superHub = await SuperHubModel.findById(subHub.superHubId).lean() as any;
                if (superHub) resolvedSuperHubName = superHub.name;
              } catch { /* non-fatal */ }
            }
          }
        } catch (hubLookupErr) {
          console.error("Hub lookup error:", hubLookupErr);
        }

        if (input.couponCode) {
          try {
            const hub = await getHubModels(input.hubDbName);
            const code = String(input.couponCode).trim().toUpperCase();
            const coupon = await hub.Coupon.findOne({ code, isActive: true }).lean() as any;
            if (coupon) {
              // (maxUsage enforcement already ran in the pre-flight block above)
              const cartTotal = sumPricedItems(input.items as any[]);
              const discountAmount =
                input.discountAmount ??
                (coupon.type === "flat"
                  ? Math.min(coupon.discountValue, cartTotal)
                  : Math.round((cartTotal * coupon.discountValue) / 100));
              resolvedCoupon = {
                couponId: coupon._id,
                code: coupon.code,
                couponTitle: coupon.title ?? "",
                discountType: coupon.type,
                discountValue: coupon.discountValue,
                discountAmount,
              };
            }
          } catch (couponLookupErr) {
            console.error("Coupon details lookup error:", couponLookupErr);
          }
        }
      }

      // Compute financials
      const itemsTotal = sumPricedItems(input.items as any[]);
      const subtotal = input.subtotal ?? itemsTotal;
      const discount = input.discount ?? input.discountAmount ?? (resolvedCoupon?.discountAmount ?? 0);
      const slotCharge = Number(input.slotCharge ?? input.instantDeliveryCharge ?? 0);

      const deliveryCharge = (input.deliveryType ?? "delivery") === "delivery"
        ? Number(input.deliveryCharge ?? 0)
        : 0;
      // The selected area's flat delivery fee is charged once per order.
      // Instant timeslot surcharges remain separate.
      const total = subtotal - discount + deliveryCharge + slotCharge;
      if (!isInternalPaymentFinalizer && !sessionCustomerPhone && total > 0) {
        return res.status(400).json({ message: "Complete payment through checkout before placing this order." });
      }
      if (verifiedPhonePePayment) {
        const walletPaid = (input.payments ?? [])
          .filter((payment: any) => payment.mode === "wallet")
          .reduce((sum: number, payment: any) => sum + Number(payment.amount ?? 0), 0);
        if (Math.round((total - walletPaid) * 100) !== verifiedPhonePePayment.amountPaise) {
          return res.status(409).json({ message: "The paid amount no longer matches the order total. Please contact support." });
        }
      }

      // Build coupon arrays
      const couponIds = resolvedCoupon ? [resolvedCoupon.couponId.toString()] : [];
      const couponCodes = resolvedCoupon ? [resolvedCoupon.code] : [];
      const coupons = resolvedCoupon ? [resolvedCoupon] : [];

      // Derive paymentMode
      const paymentMode = input.paymentMode ?? (input.paymentMethod === "upi" ? "upi" : "cash");

      // Extract UPI transaction ID (Razorpay payment ID) from the payments array.
      // Set on all UPI-paid orders so the admin panel can find it at the top level
      // without digging into the payments array.
      const upiTransactionId =
        (input.payments ?? []).find((p: any) => p.mode === "upi" && p.reference)?.reference ?? null;

      const deliveryDate = input.deliveryDate ?? getIndiaDateKey();

      const cleanedItems = (input.items as any[]).map(({
        productId,
        name,
        price,
        basePrice,
        cityArea,
        cityAreaCharge,
        quantity,
        unit,
        weightKgPerUnit,
        weightMinKgPerUnit,
        weightMaxKgPerUnit,
        fishBatchId,
        fishWeightKg,
        bulkOptionId,
        inventoryBatchId,
        batchNumber,
        pieces,
        serves,
        imageUrl,
        cuttingMethods,
        offerId,
        offerName,
        offerSectionId,
        offerSectionTitle,
        offerCatalogPrice,
        offerEffectivePrice,
        offerIsFree,
        offerWeightOptionId,
        offerWeightOption,
        offerCuttingOptionId,
        offerCuttingOption,
        comboIncludes,
        addOns,
      }) => ({
        productId,
        name,
        price,
        basePrice: basePrice ?? null,
        cityArea: cityArea ?? input.cityArea ?? null,
        cityAreaCharge: cityAreaCharge ?? input.cityAreaCharge ?? 0,
        quantity,
        unit: unit ?? null,
        weightKgPerUnit: weightKgPerUnit ?? null,
        weightMinKgPerUnit: weightMinKgPerUnit ?? null,
        weightMaxKgPerUnit: weightMaxKgPerUnit ?? null,
        fishBatchId: fishBatchId ?? null,
        fishWeightKg: fishWeightKg ?? null,
        bulkOptionId: bulkOptionId ?? null,
        ...(inventoryBatchId ? { inventoryBatchId } : {}),
        ...(batchNumber ? { batchNumber } : {}),
        pieces: pieces ?? null,
        serves: serves ?? null,
        imageUrl: imageUrl ?? null,
        cuttingMethods: Array.isArray(cuttingMethods) ? cuttingMethods : [],
        ...(offerId ? {
          offerId,
          offerName: offerName ?? null,
          offerSectionId,
          offerSectionTitle: offerSectionTitle ?? null,
          offerCatalogPrice: offerCatalogPrice ?? null,
          offerEffectivePrice: offerEffectivePrice ?? null,
          offerIsFree: offerIsFree === true,
          offerWeightOptionId: offerWeightOptionId ?? null,
          offerWeightOption: offerWeightOption ?? null,
          offerCuttingOptionId: offerCuttingOptionId ?? null,
          offerCuttingOption: offerCuttingOption ?? null,
        } : {}),
        ...(Array.isArray(comboIncludes) ? { comboIncludes } : {}),
        ...(Array.isArray(addOns) && addOns.length > 0
          ? { addOns: toOrderAddOnSnapshots(addOns) }
          : {}),
      }));

      // Fetch customer email from DB if not provided in payload
      let resolvedEmail: string | null = input.email ?? null;
      if (!resolvedEmail && input.customerId) {
        try {
          const { CustomerDbModel } = await import("./customerDb");
          const cust = await CustomerDbModel.findById(input.customerId).select("email").lean() as any;
          if (cust?.email) resolvedEmail = cust.email;
        } catch { /* non-fatal */ }
      }

      // Build deliveryAddressDetail with _id as a plain string at the end
      // (matching admin POS format — not a Mongoose ObjectId / $oid object).
      const rawAddr = input.deliveryAddressDetail;
      const addrDetail = rawAddr
        ? {
            name: rawAddr.name ?? null,
            phone: rawAddr.phone ?? null,
            building: rawAddr.building ?? null,
            street: rawAddr.street ?? null,
            area: rawAddr.area ?? null,
            cityArea: rawAddr.cityArea ?? input.cityArea ?? null,
            city: rawAddr.city ?? input.cityArea ?? null,
            pincode: rawAddr.pincode ?? null,
            type: rawAddr.type ?? "house",
            label: rawAddr.label ?? "Home",
            instructions: rawAddr.instructions ?? "",
            ...(getValidAddressCoordinates(rawAddr) ?? {}),
            _id: rawAddr._id ? String(rawAddr._id) : null,
          }
        : null;

      // Build orderInput in the exact field order used by the admin POS schema.
      // orderId is intentionally omitted here — it is appended LAST via
      // findByIdAndUpdate after the document is saved (matching admin behaviour).
      const paymentState = verifiedRazorpayPayment
        ? buildSuccessfulRazorpayPaymentState({
            total,
            paymentAmount: verifiedRazorpayPayment.amount,
            paymentId: verifiedRazorpayPayment.id,
            existingPayments: input.payments,
          })
        : verifiedPhonePePayment
        ? (() => {
            const walletPayments = (input.payments ?? [])
              .filter((payment: any) => payment.mode === "wallet");
            const payments = [
              ...walletPayments,
              {
                mode: "upi",
                amount: verifiedPhonePePayment!.amount,
                reference: verifiedPhonePePayment!.transactionId,
                paidAt: new Date().toISOString(),
              },
            ];
            const paidAmount = payments.reduce(
              (sum: number, payment: any) => sum + Number(payment.amount ?? 0),
              0,
            );
            return {
              paymentStatus: paidAmount >= total ? "paid" : "partial",
              payments,
              paidAmount,
              dueAmount: Math.max(0, total - paidAmount),
              paymentMode: "upi",
              upiVariant: input.upiVariant ?? null,
              upiTransactionId: verifiedPhonePePayment!.transactionId,
            };
          })()
        : {
            paymentStatus: input.paymentStatus ?? "unpaid",
            payments: input.payments ?? [],
            paidAmount: input.paidAmount ?? 0,
            dueAmount: input.dueAmount ?? total,
            paymentMode,
            upiVariant: input.upiVariant ?? null,
            upiTransactionId,
          };
      const pendingPaymentCreatedAt = isPendingOnlinePaymentCreation ? new Date() : null;
      const pendingPaymentExpiresAt = pendingPaymentCreatedAt
        ? createPendingPaymentExpiry(pendingPaymentCreatedAt)
        : null;

      const orderInput: any = {
        customerId: input.customerId ?? null,
        customerName: input.customerName,
        phone: input.phone,
        email: resolvedEmail,
        items: cleanedItems,
        subtotal,
        discount,
        slotCharge,
        deliveryCharge,
        total,
        deliveryType: input.deliveryType ?? "delivery",
        address: input.address,
        deliveryArea: input.deliveryArea,
        cityArea: input.cityArea ?? null,
        cityAreaCharge: Number(input.cityAreaCharge ?? 0),
        deliveryAddressDetail: addrDetail,
        pickupLocation: "",
        notes: input.notes?.trim() || null,
        voiceNoteId: input.voiceNoteId ?? null,
        status: "pending",
        source: isQuickOrderFinalizer ? "quickorder" : "online",
        ...(input.attribution && input.attribution.ts <= Date.now() && Date.now() - input.attribution.ts <= 7 * 24 * 60 * 60 * 1000 ? {
          utm_source: input.attribution.utm_source || null,
          utm_medium: input.attribution.utm_medium || null,
          utm_campaign: input.attribution.utm_campaign || null,
          utm_content: input.attribution.utm_content || null,
          fbclid: input.attribution.fbclid || null,
        } : {}),
        subHubId: resolvedSubHubId ?? null,
        subHubName: resolvedSubHubName ?? null,
        superHubId: resolvedSuperHubId ?? null,
        superHubName: resolvedSuperHubName ?? null,
        couponIds,
        couponCodes,
        coupons,
        ...paymentState,
        ...(pendingPaymentExpiresAt ? { pendingPaymentExpiresAt } : {}),
        ...(pendingPaymentCreatedAt ? { createdAt: pendingPaymentCreatedAt } : {}),
        inventoryDeducted: false,
        inventoryReviewRequired,
         orderType: input.orderType ?? null,
        scheduleType: input.scheduleType ?? "slot",
        deliveryDate,
        nextDayOrder: input.nextDayOrder ?? false,
        timeslotId: input.timeslotId ?? null,
        timeslotLabel: input.timeslotLabel ?? null,
        timeslotStart: input.timeslotStart ?? null,
        timeslotEnd: input.timeslotEnd ?? null,
        razorpayOrderId: verifiedRazorpayPayment?.orderId ?? input.razorpayOrderId ?? null,
        phonepeOrderId: verifiedPhonePePayment?.merchantOrderId ?? input.phonepeOrderId ?? null,
      };

      const OrderModel = getOrderModel();
      let order: any;
      let generatedOrderId: string;
      if (pendingExistingOrderId) {
        const updatedPendingOrder = await OrderModel.findOneAndUpdate(
          {
            _id: pendingExistingOrderId,
            paymentStatus: "pending",
            pendingPaymentExpiresAt: { $gt: new Date() },
          },
          {
            $set: { ...orderInput, updatedAt: new Date() },
            $unset: { pendingPaymentExpiresAt: 1, failedPaymentCleanupAt: 1 },
          },
          { new: true },
        ).lean() as any;
        if (!updatedPendingOrder) {
          const existingFinalizedOrder = await storage.getOrderRequest(pendingExistingOrderId);
          if (["completed", "paid"].includes(String(existingFinalizedOrder?.paymentStatus))) {
            return res.status(200).json(existingFinalizedOrder);
          }
          return res.status(409).json({ message: "The pending order is no longer available to finalize." });
        }

        generatedOrderId = String(updatedPendingOrder.orderId ?? "");
        if (!generatedOrderId) {
          generatedOrderId = await generateOrderId();
          await OrderModel.findByIdAndUpdate(pendingExistingOrderId, {
            $set: { orderId: generatedOrderId, inventoryDeducted: false, inventoryReviewRequired },
          });
        }
        order = await storage.getOrderRequest(pendingExistingOrderId);
        if (!order) throw new Error("The finalized order could not be reloaded.");
      } else {
        order = await storage.createOrderRequest(orderInput);
        // Generate orderId AFTER the document is saved — countDocuments gives the correct
        // shared sequence across admin + online orders, and $set appends orderId as the
        // last field (matching admin POS document structure).
        generatedOrderId = await generateOrderId();
        // orderId and inventoryDeducted are set together in one update AFTER save,
        // so both appear after createdAt/updatedAt — matching admin POS field order exactly.
        await OrderModel.findByIdAndUpdate(order.id, {
          $set: {
            orderId: generatedOrderId,
            inventoryDeducted: false,
            inventoryReviewRequired,
          },
        });
        order.orderId = generatedOrderId;
      }

      if (input.voiceNoteId) {
        try {
          await markOrderVoiceNoteAttached(input.voiceNoteId);
        } catch (error) {
          console.error("[orders.create] Could not mark voice note as attached:", error);
        }
      }

      // A provisional Razorpay order is intentionally visible in MongoDB, but it
      // must not be presented as a placed/paid order to the customer or downstream
      // systems until the capture has been verified.
      if (isPendingOnlinePaymentCreation) {
        return res.status(201).json(order);
      }

      const orderItemsTotal = sumPricedItems(order.items as any[]);

      if (input.customerId) {
        await storage.pushOrderToCustomer(order.phone, {
          orderId: generatedOrderId,
          customerName: order.customerName,
          phone: order.phone,
          deliveryArea: order.deliveryArea,
          address: order.address,
          items: order.items,
          status: order.status,
          notes: order.notes ?? null,
          total: (order as any).total ?? orderItemsTotal,
          placedAt: order.createdAt,
        }, input.customerId);
      }

      // Quick Order has no WhatsApp connection or notification side effect.
      if (!isQuickOrderFinalizer) {
        try {
          const itemsList = (order.items as any[])
            .flatMap((item: any) => [
              `• ${item.name} x${item.quantity ?? 1} — ₹${(item.price ?? 0) * (item.quantity ?? 1)}`,
              ...(item.addOns ?? []).map((addOn: any) =>
                `  • Add-on: ${addOn.name} x${addOn.quantity} — ₹${addOn.price * addOn.quantity}`,
              ),
            ])
            .join("\n");
          const paymentLabel = (order as any).paymentMethod === "upi" ? "UPI (Paid)" : "Cash on Delivery";
          sendWhatsApp("order_confirmed_fishtokri", order.phone, [
            order.customerName || "Customer",
            generatedOrderId,
            order.address || order.deliveryArea || "Your address",
            itemsList,
            total.toString(),
            paymentLabel,
          ]).catch(() => {});
        } catch (waErr) {
          console.error("[WhatsApp] Order confirmation error:", waErr);
        }
      }

      // Track coupon in activeCoupons after successful order creation
      if (input.customerId && input.couponCode && input.hubDbName && resolvedCoupon) {
        try {
          await addActiveCoupon(
            order.phone,
            String(resolvedCoupon.couponId ?? ""),
            resolvedCoupon.code,
            resolvedCoupon.couponTitle ?? "",
            order.subHubId ?? "",
            order.id
          );
        } catch (couponErr) {
          console.error("Coupon usage update error:", couponErr);
        }
      }

      // Increment the rolling today/next-day count only for those dates. The
      // schema has no per-calendar-date count field for later preorder dates.
      if (input.timeslotStart && input.hubDbName && input.scheduleType !== "instant") {
        try {
          const hub = await getHubModels(input.hubDbName);
          const today = new Date();
          const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
          const tomorrow = new Date(today);
          tomorrow.setDate(tomorrow.getDate() + 1);
          const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
          const countField =
            input.deliveryDate === todayStr ? "todaysOrderCount" :
            input.deliveryDate === tomorrowStr ? "nextDayOrderCount" :
            null;
          if (countField) {
            await hub.Timeslot.findOneAndUpdate(
              { startTime: input.timeslotStart },
              { $inc: { [countField]: 1 } },
              { strict: false }
            );
          }
        } catch (timeslotCountErr) {
          console.error("[Timeslot] Count increment error:", timeslotCountErr);
        }
      }

      // Deduct wallet balance — read from payments[].mode === "wallet" (admin-compatible)
      const walletPayments = (input.payments ?? []).filter((p: any) => p.mode === "wallet");
      const walletUsed = walletPayments.reduce((sum: number, p: any) => sum + Number(p.amount ?? 0), 0);
      if (walletUsed > 0 && input.customerId) {
        try {
          await CustomerDbModel.findByIdAndUpdate(input.customerId, {
            $inc: { walletBalance: -walletUsed },
          });
          console.log(`[Wallet] Deducted ₹${walletUsed} from customer ${input.customerId}`);
        } catch (walletErr) {
          console.error("[Wallet] Deduction error:", walletErr);
        }
      }

      res.status(201).json(order);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join('.') });
      }
      const statusCode = Number((err as any)?.statusCode);
      if (statusCode === 400 || statusCode === 409) {
        return res.status(statusCode).json({
          message: (err as any).message || "Checkout prices changed. Please review your cart.",
          ...((err as any).code ? { code: (err as any).code } : {}),
        });
      }
      console.error("[orders.create] Order creation failed:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get(api.orders.list.path, requireAuth, async (req, res) => {
    const orders = await storage.getOrderRequests();
    res.json(orders);
  });

  app.get("/api/orders/by-phone/:phone", async (req, res) => {
    const { phone } = req.params;
    if (!phone) return res.status(400).json({ message: "Phone required" });
    const orders = await storage.getOrdersByPhone(phone);
    res.json(orders);
  });

  app.patch(api.orders.updateStatus.path, requireAuth, async (req, res) => {
    try {
      const input = api.orders.updateStatus.input.parse(req.body);

      // Fetch old order before updating so we know the previous status
      const oldOrder = await storage.getOrderRequest(req.params.id);
      const oldStatus = oldOrder?.status ?? "pending";

      const order = await storage.updateOrderRequestStatus(req.params.id, input.status);
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }
      await storage.updateCustomerOrderStatus(order.phone, order.id, input.status);
      if (
        oldStatus !== input.status &&
        input.status === "out_for_delivery" &&
        order.source === "quickorder" &&
        isRazorpayOrderPaymentComplete(order.paymentStatus)
      ) {
        notifyQuickOrderDispatch(order);
      }

      // ── Coupon lifecycle ────────────────────────────────────────────────
      const couponCode = order.coupon?.code;
      const couponId   = order.coupon?.couponId ?? "";
      if (couponCode && couponId) {
        const ACTIVE_STATUSES = new Set(["pending", "confirmed", "out_for_delivery", "takeaway"]);
        const wasActive    = ACTIVE_STATUSES.has(oldStatus);
        const isNowActive  = ACTIVE_STATUSES.has(input.status);
        const wasCancelled = oldStatus === "cancelled";
        const isDelivered  = input.status === "delivered";
        const isCancelled  = input.status === "cancelled";

        try {
          const couponTitle = order.coupon?.couponTitle ?? "";

          if (wasActive && isCancelled) {
            // Order cancelled → release coupon back
            await removeActiveCoupon(order.phone, couponId, order.id);
          } else if (wasActive && isDelivered) {
            // Order delivered → move coupon to permanent history
            await removeActiveCoupon(order.phone, couponId, order.id);
            await addDeliveredCoupon(order.phone, couponId, couponCode, couponTitle, order.subHubId ?? "", order.id);
          } else if (wasCancelled && isDelivered) {
            // Cancelled → delivered (rare): push directly to permanent history, no active entry to remove
            await addDeliveredCoupon(order.phone, couponId, couponCode, couponTitle, order.subHubId ?? "", order.id);
          } else if (wasCancelled && isNowActive) {
            // Un-cancel → re-lock coupon in active orders
            await addActiveCoupon(order.phone, couponId, couponCode, couponTitle, order.subHubId ?? "", order.id);
          } else if (oldStatus === "delivered" && isNowActive) {
            // Un-deliver → move coupon back to active
            await removeDeliveredCoupon(order.phone, couponId, order.id);
            await addActiveCoupon(order.phone, couponId, couponCode, couponTitle, order.subHubId ?? "", order.id);
          }
        } catch (couponLifecycleErr) {
          console.error("[Coupon lifecycle] Error:", couponLifecycleErr);
        }
      }

      res.json(order);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // ── Coupon apply / validate ──────────────────────────────────────────────
  app.post("/api/coupon/apply", async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ valid: false, message: "No hub selected" });

      const { couponCode, cartTotal } = req.body;
      if (!couponCode || cartTotal === undefined) {
        return res.status(400).json({ valid: false, message: "Missing required fields" });
      }

      const code = String(couponCode).trim().toUpperCase();

      // ── Step 1: Check coupon exists and is active ─────────────────────────
      const coupon = await hub.Coupon.findOne({ code, isActive: true }).lean() as any;
      if (!coupon) {
        return res.json({ valid: false, message: "Invalid or inactive coupon code" });
      }
      if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
        return res.json({ valid: false, message: "This coupon has expired" });
      }
      const sessionPhone =
        String(req.session?.customerPhone ?? "").replace(/\D/g, "").slice(-10);
      if (!sessionPhone && (coupon.isFirstTimeOnly || code === "WELCOME100")) {
        return res.json({ valid: false, message: "This coupon requires a verified customer account." });
      }
      if ((coupon.minOrderAmount ?? 0) > cartTotal) {
        return res.json({ valid: false, message: `Minimum order of ₹${coupon.minOrderAmount} required` });
      }

      // ── Step 2: Per-user coupon usage check (activeCoupons + usedCoupons) ──
      if (sessionPhone) {
        const phone = sessionPhone;
        const couponId = String(coupon._id);

        const custDoc = await CustomerDbModel.findOne(
          { phone },
          { activeCoupons: 1, usedCoupons: 1 }
        ).lean() as any;

        // Active usage: find entry in activeCoupons keyed by couponId
        const activeEntry = (custDoc?.activeCoupons ?? []).find(
          (ac: any) => String(ac.couponId) === couponId
        );
        const activeCount = activeEntry
          ? (activeEntry.usedCount != null ? Number(activeEntry.usedCount) : 1)
          : 0;

        // Historical usage: count entries in usedCoupons (one per delivered order)
        const historicalCount = (custDoc?.usedCoupons ?? []).filter(
          (uc: any) => String(uc.couponId) === couponId
        ).length;

        const totalUsed = activeCount + historicalCount;

        // Per-customer limit: isFirstTimeOnly → 1; maxUsage > 0 → that value; else unlimited
        const isFirstTimeOnly = coupon.isFirstTimeOnly || code === "WELCOME100";
        const perCustomerLimit: number | null = isFirstTimeOnly
          ? 1
          : (coupon.maxUsage != null && coupon.maxUsage > 0 ? coupon.maxUsage : null);

        if (perCustomerLimit !== null && totalUsed >= perCustomerLimit) {
          const message = isFirstTimeOnly
            ? (code === "WELCOME100" ? "WELCOME100 can be used only once per account" : "This coupon is for first-time use only")
            : `Coupon usage limit reached (max ${perCustomerLimit} use${perCustomerLimit === 1 ? "" : "s"} per customer)`;
          return res.json({ valid: false, message });
        }
      }

      const discountAmount = coupon.type === "flat"
        ? Math.min(coupon.discountValue, cartTotal)
        : Math.round((cartTotal * coupon.discountValue) / 100);

      return res.json({ valid: true, discountAmount, message: "Coupon applied successfully" });
    } catch (err) {
      console.error("Coupon apply error:", err);
      res.status(500).json({ valid: false, message: "Failed to validate coupon" });
    }
  });

  // ── Coupon user-usage endpoint (for frontend per-user limit checks) ──────
  app.get("/api/coupons/user-usage", async (req, res) => {
    try {
      const phone = (req.session as any).customerPhone as string | undefined;
      if (!phone) return res.json({});

      const hub = await getReqHubModels(req);
      if (!hub) return res.json({});

      const [customer, coupons] = await Promise.all([
        CustomerDbModel.findOne({ phone }, { activeCoupons: 1, usedCoupons: 1 }).lean() as any,
        hub.Coupon.find({ isActive: true }).lean() as any[],
      ]);

      const allUsedCoupons: any[] = customer?.usedCoupons ?? [];
      const activeCoupons: any[] = customer?.activeCoupons ?? [];

      const result: Record<string, { usedCount: number; limit: number | null; isExhausted: boolean; message: string }> = {};
      for (const coupon of coupons) {
        const couponId = String(coupon._id);

        // Active usage: usedCount from activeCoupons entry (non-delivered orders)
        const activeEntry = activeCoupons.find((ac: any) => String(ac.couponId) === couponId);
        const activeCount = activeEntry
          ? (activeEntry.usedCount != null ? Number(activeEntry.usedCount) : 1)
          : 0;

        // Historical usage: count entries in usedCoupons (one per delivered order)
        const historicalCount = allUsedCoupons.filter(
          (uc: any) => String(uc.couponId) === couponId
        ).length;

        const usedCount = activeCount + historicalCount;

        // Per-customer limit: isFirstTimeOnly → 1; maxUsage > 0 → that value; else unlimited
        const isFirstTimeOnly = coupon.isFirstTimeOnly || coupon.code === "WELCOME100";
        const limit: number | null = isFirstTimeOnly
          ? 1
          : (coupon.maxUsage != null && coupon.maxUsage > 0 ? coupon.maxUsage : null);

        const isExhausted = limit !== null && usedCount >= limit;
        const message = isExhausted
          ? isFirstTimeOnly
            ? coupon.code === "WELCOME100"
              ? "WELCOME100 can be used only once per account"
              : "This coupon is for first-time use only"
            : `Coupon usage limit reached (max ${limit} use${limit === 1 ? "" : "s"} per customer)`
          : "";
        result[coupon.code] = { usedCount, limit, isExhausted, message };
      }
      return res.json(result);
    } catch (err) {
      console.error("User usage fetch error:", err);
      res.status(500).json({});
    }
  });

  // ── Coupon routes ────────────────────────────────────────────────────────
  app.get("/api/coupons", async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.json([]);
    const docs = await hub.Coupon.find({ isActive: true }).lean();
    res.json(docs.map(toCoupon));
  });

  app.get("/api/coupons/product/:productId", async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.json([]);
      const product = await hub.Product.findById(req.params.productId).lean() as any;
      if (!product) return res.status(404).json({ message: "Product not found" });
      const couponIds = (product.couponIds ?? []).map((id: any) => id.toString());
      if (couponIds.length === 0) return res.json([]);
      const docs = await hub.Coupon.find({ _id: { $in: couponIds }, isActive: true }).lean();
      res.json(docs.map(toCoupon));
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch product coupons" });
    }
  });

  app.post("/api/coupons", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const doc = await hub.Coupon.create({ ...req.body, createdAt: new Date(), updatedAt: new Date() });
      res.status(201).json(toCoupon(doc));
    } catch (err: any) {
      res.status(400).json({ message: err.message || "Failed to create coupon" });
    }
  });

  app.patch("/api/coupons/:id", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const doc = await hub.Coupon.findByIdAndUpdate(
        req.params.id,
        { ...req.body, updatedAt: new Date() },
        { new: true }
      ).lean();
      if (!doc) return res.status(404).json({ message: "Coupon not found" });
      res.json(toCoupon(doc));
    } catch (err: any) {
      res.status(400).json({ message: err.message || "Failed to update coupon" });
    }
  });

  app.delete("/api/coupons/:id", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      await hub.Coupon.findByIdAndDelete(req.params.id);
      res.status(204).send();
    } catch (err) {
      res.status(500).json({ message: "Failed to delete coupon" });
    }
  });

  // ── Coupon location usage limits (admin) ──────────────────────────────────
  // GET all location usage docs for this hub
  app.get("/api/coupon-location-usage", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.json([]);
      const docs = await hub.CouponLocationUsage.find({}).lean();
      res.json(docs);
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch coupon location usage" });
    }
  });

  // PATCH: set or update maxUsageLimit for a coupon in this location
  app.patch("/api/coupon-location-usage/:couponCode", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const code = req.params.couponCode.toUpperCase();
      const { maxUsageLimit } = req.body;
      const doc = await hub.CouponLocationUsage.findOneAndUpdate(
        { couponCode: code },
        { maxUsageLimit: maxUsageLimit ?? null },
        { upsert: true, new: true }
      ).lean();
      res.json(doc);
    } catch (err: any) {
      res.status(400).json({ message: err.message || "Failed to update location usage limit" });
    }
  });

  // Assign coupons to a product
  app.patch("/api/products/:id/coupons", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const { couponIds } = req.body as { couponIds: string[] };
      const doc = await hub.Product.findByIdAndUpdate(
        req.params.id,
        { couponIds, updatedAt: new Date() },
        { new: true }
      ).lean();
      if (!doc) return res.status(404).json({ message: "Product not found" });
      res.json(toProduct(doc));
    } catch (err) {
      res.status(500).json({ message: "Failed to update product coupons" });
    }
  });

  // Carousel routes
  app.get("/api/carousel", async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.json([]);
    const docs = await hub.Carousel.find({ isActive: true }).sort({ order: 1 }).lean();
    res.json(docs.map(toCarousel));
  });

  app.post("/api/carousel", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertCarouselSlideSchema.parse(req.body);
      const doc = await hub.Carousel.create(input);
      res.status(201).json(toCarousel(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.patch("/api/carousel/:id", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertCarouselSlideSchema.partial().parse(req.body);
      const doc = await hub.Carousel.findByIdAndUpdate(req.params.id, input, { new: true }).lean();
      if (!doc) return res.status(404).json({ message: "Slide not found" });
      res.json(toCarousel(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.delete("/api/carousel/:id", requireAuth, async (req, res) => {
    const hub = await getReqHubModels(req);
    if (hub) await hub.Carousel.findByIdAndDelete(req.params.id);
    res.status(204).end();
  });

  // Category routes
  app.get("/api/categories", async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.json([]);
    const docs = await hub.Category.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
    res.json(docs.map(toCategory));
  });

  app.post("/api/categories", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertCategorySchema.parse(req.body);
      const doc = await hub.Category.findOneAndUpdate(
        { name: input.name },
        { $set: input },
        { new: true, upsert: true }
      ).lean();
      res.status(201).json(toCategory(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.patch("/api/categories/:id", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertCategorySchema.partial().parse(req.body);
      const doc = await hub.Category.findByIdAndUpdate(req.params.id, { $set: input }, { new: true }).lean();
      if (!doc) return res.status(404).json({ message: "Category not found" });
      res.json(toCategory(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.delete("/api/categories/:id", requireAuth, async (req, res) => {
    const hub = await getReqHubModels(req);
    if (hub) await hub.Category.findByIdAndUpdate(req.params.id, { isActive: false });
    res.status(204).end();
  });

  // Sections routes
  app.get("/api/sections", async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.json([]);
    const docs = await hub.Section.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
    res.json(docs.map(toSection));
  });

  app.get("/api/bulk-offers", async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.json([]);
      const sections = await hub.Section.find({
        type: "offer_bulk",
        isActive: true,
      }).select("_id").lean() as any[];
      if (!sections.length) return res.json([]);

      const sectionIds = sections.flatMap((section) => [
        section._id,
        String(section._id),
      ]);
      const offers = await hub.BulkOffer.find({
        isActive: true,
        sectionId: { $in: sectionIds },
      }).sort({ sortOrder: 1, _id: 1 }).lean();
      res.json(offers.map(toBulkOffer));
    } catch (error) {
      console.error("[bulk offers] Failed to load active offers:", error);
      res.status(500).json({ message: "Failed to load bulk offers." });
    }
  });

  app.post("/api/sections", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertSectionSchema.parse(req.body);
      const doc = await hub.Section.create({
        ...input,
        type: input.type ?? "products",
        isActive: input.isActive ?? true,
      });
      res.status(201).json(toSection(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.patch("/api/sections/:id", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertSectionSchema.partial().parse(req.body);
      const doc = await hub.Section.findByIdAndUpdate(req.params.id, { $set: input }, { new: true }).lean();
      if (!doc) return res.status(404).json({ message: "Section not found" });
      res.json(toSection(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.delete("/api/sections/:id", requireAuth, async (req, res) => {
    const hub = await getReqHubModels(req);
    if (hub) await hub.Section.findByIdAndDelete(req.params.id);
    res.status(204).end();
  });

  // Combo routes
  app.get("/api/combos", async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.json([]);
    const docs = await hub.Combo.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
    res.json(docs.map(toCombo));
  });

  app.get("/api/combos/:id", async (req, res) => {
    const hub = await getReqHubModels(req);
    if (!hub) return res.status(404).json({ message: "Combo not found" });
    const doc = await hub.Combo.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ message: "Combo not found" });
    res.json(toCombo(doc));
  });

  app.post("/api/combos", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertComboSchema.parse(req.body);
      const doc = await hub.Combo.create({
        ...input,
        isActive: (input as any).isActive ?? true,
        sortOrder: (input as any).sortOrder ?? 0,
      });
      res.status(201).json(toCombo(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.patch("/api/combos/:id", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      const input = insertComboSchema.partial().parse(req.body);
      const doc = await hub.Combo.findByIdAndUpdate(req.params.id, { $set: input }, { new: true }).lean();
      if (!doc) return res.status(404).json({ message: "Combo not found" });
      res.json(toCombo(doc));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.delete("/api/combos/:id", requireAuth, async (req, res) => {
    const hub = await getReqHubModels(req);
    if (hub) await hub.Combo.findByIdAndUpdate(req.params.id, { isActive: false });
    res.status(204).end();
  });

  // ── Timeslot routes ─────────────────────────────────────────────────────
  const DEFAULT_TIMESLOTS = [
    { label: "Early Morning Delivery", startTime: "5:30 AM", endTime: "7:00 AM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 1 },
    { label: "Morning Delivery", startTime: "7:00 AM", endTime: "8:30 AM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 2 },
    { label: "Late Morning Delivery", startTime: "9:00 AM", endTime: "10:30 AM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 3 },
    { label: "Midday Delivery", startTime: "11:00 AM", endTime: "12:30 PM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 4 },
    { label: "Afternoon Delivery", startTime: "2:00 PM", endTime: "3:30 PM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 5 },
    { label: "Late Afternoon Delivery", startTime: "4:00 PM", endTime: "5:30 PM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 6 },
    { label: "Evening Delivery", startTime: "6:00 PM", endTime: "7:30 PM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 7 },
    { label: "Night Delivery", startTime: "8:00 PM", endTime: "9:30 PM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 8 },
    { label: "Late Night Delivery", startTime: "10:00 PM", endTime: "11:30 PM", isInstant: false, extraCharge: 0, isActive: true, sortOrder: 9 },
  ];

  const INSTANT_TIMESLOT = {
    id: "instant",
    label: "Instant Delivery",
    startTime: null,
    endTime: null,
    isInstant: true,
    extraCharge: 49,
    isActive: true,
    sortOrder: 0,
  };

  const toTimeslot = (doc: any) => ({
    id: doc._id.toString(),
    label: doc.label,
    startTime: doc.startTime ?? null,
    endTime: doc.endTime ?? null,
    isInstant: doc.isInstant ?? false,
    extraCharge: doc.extraCharge ?? 0,
    isActive: doc.isActive ?? true,
    sortOrder: doc.sortOrder ?? 0,
    orderLimit: doc.orderLimit ?? 10,
    todaysOrderCount: doc.todaysOrderCount ?? 0,
    nextDayOrderCount: doc.nextDayOrderCount ?? 0,
    limitedByOrders: doc.limitedByOrders ?? false,
    activeDays: doc.activeDays ?? [],
  });

  app.get("/api/timeslots", async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.json([]);
      const docs = await hub.Timeslot.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
      res.json(docs.map(toTimeslot));
    } catch {
      res.json([]);
    }
  });

  // Seed default timeslots into the hub DB (admin only)
  app.post("/api/timeslots/seed", requireAuth, async (req, res) => {
    try {
      const hub = await getReqHubModels(req);
      if (!hub) return res.status(400).json({ message: "No hub selected" });
      await hub.Timeslot.deleteMany({ isInstant: { $ne: true } });
      await hub.Timeslot.insertMany(DEFAULT_TIMESLOTS);
      const docs = await hub.Timeslot.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
      res.json([INSTANT_TIMESLOT, ...docs.map(toTimeslot)]);
    } catch (err) {
      res.status(500).json({ message: "Failed to seed timeslots" });
    }
  });

  // ── Customer auth & profile routes ──────────────────────────────────────

  const requireCustomer = (req: any, res: any, next: any) => {
    if (req.session?.customerPhone) return next();
    res.status(401).json({ message: "Not logged in" });
  };

  app.post("/api/customer/request-otp", async (req, res) => {
    if (TEMPORARY_GUEST_CHECKOUT_ENABLED) {
      return res.status(410).json({ message: "Account sign-in is temporarily paused. Continue as a guest at checkout." });
    }
    const { phone } = req.body;
    if (!phone || !/^\d{10}$/.test(String(phone).trim())) {
      return res.status(400).json({ message: "Valid 10-digit phone number required" });
    }
    const normalised = String(phone).trim();
    const accessToken = process.env.META_WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneNumberId = process.env.META_WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!accessToken || !phoneNumberId) {
      return res.status(503).json({ message: "OTP service is not configured. Please try again later." });
    }

    try {
      if (!await allowOtpAttempt("request", normalised, req.ip || "unknown")) {
        return res.status(429).json({ message: "Too many OTP requests. Please try again later." });
      }
    } catch {
      return res.status(503).json({ message: "OTP service is temporarily unavailable. Please try again later." });
    }

    const otp = String(randomInt(0, 10 ** OTP_DIGIT_COUNT)).padStart(OTP_DIGIT_COUNT, "0");
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);
    await OtpModel.findOneAndUpdate(
      { phone: normalised },
      { otp, expiresAt },
      { upsert: true, new: true }
    );

    try {
      const result = await sendMetaWhatsAppOtp({
        accessToken,
        phoneNumberId,
        recipientPhone: `91${normalised}`,
        otp,
        templateName: process.env.META_WHATSAPP_OTP_TEMPLATE?.trim() || "otp_website",
        languageCode: process.env.META_WHATSAPP_OTP_LANGUAGE?.trim() || "en_US",
        apiVersion: process.env.META_GRAPH_API_VERSION?.trim() || "v26.0",
      });
      if (!result.ok) {
        await OtpModel.deleteOne({ phone: normalised, otp });
        console.error(
          `[OTP] Meta WhatsApp send failed with HTTP ${result.status}` +
          `${result.errorCode ? `, Meta code ${result.errorCode}` : ""}` +
          `${result.errorSubcode ? `, subcode ${result.errorSubcode}` : ""}.`,
        );
        return res.status(502).json({ message: "Failed to send OTP. Please try again." });
      }
    } catch (err) {
      await OtpModel.deleteOne({ phone: normalised, otp }).catch(() => undefined);
      console.error("[OTP] Meta WhatsApp request failed.");
      return res.status(502).json({ message: "Failed to send OTP. Please try again." });
    }

    res.json({ message: "OTP sent" });
  });

  app.post("/api/customer/verify-otp", async (req, res) => {
    if (TEMPORARY_GUEST_CHECKOUT_ENABLED) {
      return res.status(410).json({ message: "Account sign-in is temporarily paused. Continue as a guest at checkout." });
    }
    try {
      const { phone, otp } = req.body;
      if (!phone || !otp) return res.status(400).json({ message: "phone and otp required" });
      const normalised = String(phone).trim();
      const submittedOtp = String(otp).trim();
      if (!/^\d{10}$/.test(normalised) || !new RegExp(`^\\d{${OTP_DIGIT_COUNT}}$`).test(submittedOtp)) {
        return res.status(400).json({ message: `Enter a valid phone number and ${OTP_DIGIT_COUNT}-digit OTP` });
      }

      if (!await allowOtpAttempt("verify", normalised, req.ip || "unknown")) {
        return res.status(429).json({ message: "Too many verification attempts. Please try again later." });
      }
      // Atomically consume the code so it cannot be reused concurrently.
      const entry = await OtpModel.findOneAndDelete({
        phone: normalised,
        otp: submittedOtp,
        expiresAt: { $gt: new Date() },
      }).lean();
      if (!entry) {
        return res.status(400).json({ message: "Invalid or expired OTP" });
      }

      const customer = await storage.upsertCustomer(normalised, { phone: normalised });
      await new Promise<void>((resolve, reject) => {
        req.session.regenerate((err) => (err ? reject(err) : resolve()));
      });
      req.session.customerPhone = normalised;

      // Explicitly save the session before responding to avoid race condition
      // where the response is sent before the session is written to MongoDB
      await new Promise<void>((resolve, reject) => {
        req.session.save((err) => (err ? reject(err) : resolve()));
      });

      res.json(customer);
    } catch (err: any) {
      console.error("[verify-otp] Error:", err);
      res.status(500).json({ message: "Failed to verify OTP. Please try again." });
    }
  });

  app.get("/api/customer/me", requireCustomer, async (req, res) => {
    const customer = await storage.getCustomerByPhone(req.session.customerPhone!);
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    res.json(customer);
  });

  app.patch("/api/customer/me", requireCustomer, async (req, res) => {
    const parsed = updateCustomerSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const customer = await storage.updateCustomer(req.session.customerPhone!, parsed.data);
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    res.json(customer);
  });

  app.post("/api/customer/me/addresses", requireCustomer, async (req, res) => {
    const parsed = insertCustomerAddressSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const customer = await storage.addCustomerAddress(req.session.customerPhone!, parsed.data);
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    res.json(customer);
  });

  app.patch("/api/customer/me/addresses/:addrId", requireCustomer, async (req, res) => {
    try {
      const parsed = updateCustomerAddressSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
      const customer = await storage.updateCustomerAddress(req.session.customerPhone!, req.params.addrId, parsed.data);
      if (!customer) return res.status(404).json({ message: "Address not found" });
      res.json(customer);
    } catch (err) {
      console.error("updateCustomerAddress error:", err);
      res.status(500).json({ message: "Failed to update address" });
    }
  });

  app.delete("/api/customer/me/addresses/:addrId", requireCustomer, async (req, res) => {
    try {
      const customer = await storage.deleteCustomerAddress(req.session.customerPhone!, req.params.addrId);
      if (!customer) return res.status(404).json({ message: "Address not found" });
      res.json(customer);
    } catch (err) {
      console.error("deleteCustomerAddress error:", err);
      res.status(500).json({ message: "Failed to delete address" });
    }
  });

  app.get("/api/customer/me/orders", requireCustomer, async (req, res) => {
    const phone = req.session.customerPhone!;
    try {
      // Match the signed-in account as well as the login phone. A saved
      // delivery address may intentionally have a different recipient phone,
      // but its order must remain visible in the same account history.
      const customer = await CustomerDbModel.findOne({ phone }).select("_id").lean() as any;
      const orders = await storage.getCustomerOrdersByPhone(phone, customer?._id?.toString() ?? null);

      // Enrich order items that are missing imageUrl by looking up the product
      // in the hub's products collection using subHubName + productId.
      const enriched = await Promise.all(orders.map(async (order) => {
        const items: any[] = Array.isArray(order.items) ? order.items : [];
        const dbName = order.subHubName;

        const missingIds = items
          .filter(i => !i.imageUrl && i.productId)
          .map(i => String(i.productId));

        let imageMap: Record<string, string> = {};
        if (missingIds.length > 0 && dbName) {
          try {
            const { getHubModels } = await import("./hubConnections");
            const { Product } = await getHubModels(dbName);
            const products = await (Product as any).find(
              { _id: { $in: missingIds } },
              { imageUrl: 1 }
            ).lean() as any[];
            for (const p of products) {
              if (p.imageUrl) imageMap[String(p._id)] = p.imageUrl;
            }
          } catch { /* ignore hub lookup failures */ }
        }

        const enrichedItems = items.map(item => ({
          ...item,
          imageUrl: item.imageUrl || imageMap[String(item.productId)] || null,
        }));

        return { ...order, items: enrichedItems };
      }));

      res.json(enriched);
    } catch {
      res.json([]);
    }
  });

  app.post("/api/customer/logout", (req, res) => {
    delete req.session.customerPhone;
    res.json({ message: "Logged out" });
  });

  // ── Admin customers route ────────────────────────────────────────────────
  app.get("/api/admin/customers", requireAuth, async (_req, res) => {
    try {
      const customers = await storage.getAllCustomers();
      res.json(customers);
    } catch {
      res.status(500).json({ message: "Failed to fetch customers" });
    }
  });

  let paymentCleanupRunning = false;
  const paymentCleanupTimer = setInterval(async () => {
    if (paymentCleanupRunning) return;
    paymentCleanupRunning = true;
    try {
      await cleanupExpiredPaymentRecords({
        PendingCheckoutModel: getPendingCheckoutModel(),
        PhonePePendingCheckoutModel: getPhonePePendingCheckoutModel(),
      });
    } catch (error: any) {
      console.error("[Payment lifecycle] Pending order cleanup failed:", error?.message ?? "unknown error");
    } finally {
      paymentCleanupRunning = false;
    }
  }, 15_000);
  paymentCleanupTimer.unref?.();

  return httpServer;
}
