import { z } from "zod";
import type { PreorderMode } from "./productVisibility";
import { PREORDER_AVAILABILITY_TYPES, type PreorderAvailability } from "./preorderAvailability";

export type User = {
  id: string;
  username: string;
  password: string;
};

export type InsertUser = {
  username: string;
  password: string;
};

export type Recipe = {
  title: string;
  description: string;
  image: string;
  totalTime: string;
  prepTime: string;
  cookTime: string;
  servings: number;
  difficulty: string;
  ingredients: string[];
  method: string[];
};

export type Coupon = {
  id: string;
  code: string;
  title: string;
  description: string;
  type: "flat" | "percentage";
  discountValue: number;
  minOrderAmount: number;
  maxUsage: number | null;
  isFirstTimeOnly: boolean;
  isActive: boolean;
  applicableCategories: string[];
  expiresAt: Date | null;
  color: string;
  visibleOnWebsite: boolean;
  applicableCustomers: string[];
  createdAt: Date;
  updatedAt: Date;
};

export type ProductWeightVariant = {
  weightKg: number;
  label: string;
  weightLabel?: string;
  price: number;
  minWeightKg?: number | null;
  maxWeightKg?: number | null;
  averageWeightLabel?: string | null;
  optionId?: string | null;
  batchId?: string | null;
  batchNumber?: string | null;
  availableQuantity?: number;
  saleType?: "bulk_portion" | "whole_fish";
  pieces?: string | null;
  serves?: string | null;
};

export type Product = {
  id: string;
  name: string;
  category: string;
  subCategory: string | null;
  status: string;
  limitedStockNote: string | null;
  price: number | null;
  originalPrice: number | null;
  unit: string | null;
  imageUrl: string | null;
  isArchived: boolean;
  updatedAt: Date;
  sectionId: string | string[] | null;
  description: string | null;
  grossWeight: string | null;
  netWeight: string | null;
  variantGroupId?: string | null;
  variantLabel?: string | null;
  fishInventoryMode?: "standard" | "whole_fish" | "bulk_portions" | string;
  wholeFishInventory?: boolean;
  fishPricePerKg?: number | null;
  cuttingMethods?: string[];
  bulkSaleOptions?: Array<{
    optionId?: string;
    weightKg: number;
    label: string;
    weightLabel?: string;
    price: number;
    minWeightKg?: number | null;
    maxWeightKg?: number | null;
    averageWeightLabel?: string | null;
    availableQuantity: number;
    pieces?: string | null;
    serves?: string | null;
  }>;
  fishBatches?: Array<{
    batchId: string;
    batchNumber?: string | null;
    weightKg: number;
    price: number;
    quantity: number;
    expiryDate: string | null;
    pieces?: string | null;
    serves?: string | null;
  }>;
  pieces: string | null;
  serves: string | null;
  discountPct: number | null;
  quantity: number | null;
  availableQty: number | null;
  /** True when the product has inventory batches and every batch has expired. */
  batchExpired: boolean;
  couponIds: string[];
  recipes: Recipe[];
  preorderMode: PreorderMode;
  preorderAvailability?: PreorderAvailability | null;
  weightVariants?: ProductWeightVariant[];
  /** All configured sale options, including zero-stock options, for preorder mode. */
  preorderWeightVariants?: ProductWeightVariant[];
  marketMovement?: {
    direction: "up" | "down" | "steady";
    changeAmount: number;
    changePercent: number;
    referencePrice: number;
    comparisonLabel: string;
  } | null;
  marketRange?: {
    low: number;
    high: number;
  } | null;
  marketHistory?: Array<{
    price: number;
    changedAt: string;
  }>;
};

export type InsertProduct = {
  name: string;
  category: string;
  subCategory?: string | null;
  status?: string;
  limitedStockNote?: string | null;
  price?: number | null;
  originalPrice?: number | null;
  unit?: string | null;
  imageUrl?: string | null;
  sectionId?: string | string[] | null;
  description?: string | null;
  grossWeight?: string | null;
  netWeight?: string | null;
  pieces?: string | null;
  serves?: string | null;
  quantity?: number | null;
  recipes?: Recipe[];
  preorderMode?: PreorderMode;
  preorderAvailability?: PreorderAvailability | null;
};

export type UpdateProductRequest = Partial<InsertProduct> & { isArchived?: boolean };

export type Section = {
  id: string;
  title: string;
  type: "products" | "combos" | "preorder" | "offer_bulk";
  sortOrder: number;
  isActive: boolean;
};

export type OfferBulkCuttingOption = {
  id: string;
  name: string;
  price: number;
};

export type OfferBulkWeightOption = {
  id: string;
  weight: string;
  priceOverride: number | null;
  pieces?: string | null;
  serves?: string | null;
};

export type OfferBulkWeightOptionSnapshot = {
  id: string;
  weight: string;
  /** Effective product price after option, offer, catalog, and free rules. */
  price: number;
  pieces: string | null;
  serves: string | null;
};

export type OfferBulkItem = {
  productId: string;
  priceOverride: number | null;
  isFree: boolean;
  weightOptions?: OfferBulkWeightOption[];
  cuttingOptions: OfferBulkCuttingOption[];
};

export type BulkOffer = {
  id: string;
  name: string;
  sectionId: string;
  sortOrder: number;
  isActive: boolean;
  items: OfferBulkItem[];
};

export type InsertSection = {
  title: string;
  type?: "products" | "combos" | "preorder" | "offer_bulk";
  sortOrder?: number;
  isActive?: boolean;
};

export type OrderItem = {
  productId: string;
  quantity: number;
  name: string;
  price: number | null;
  basePrice?: number | null;
  cityArea?: string | null;
  cityAreaCharge?: number | null;
  unit?: string | null;
  weightKgPerUnit?: number | null;
  weightMinKgPerUnit?: number | null;
  weightMaxKgPerUnit?: number | null;
  fishBatchId?: string | null;
  fishWeightKg?: number | null;
  bulkOptionId?: string | null;
  inventoryBatchId?: string | null;
  batchNumber?: string | null;
  pieces?: string | null;
  serves?: string | null;
  imageUrl?: string | null;
  cuttingMethods?: string[];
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
  addOns?: Array<{
    addOnProductId: string;
    isAddOn?: boolean;
    quantity: number;
    name?: string;
    price?: number;
    weight?: string | null;
    unit?: string | null;
    description?: string | null;
    imageUrl?: string | null;
  }>;
  comboIncludes?: Array<{
    productId: string;
    label: string;
    quantity: number;
    cuttingMethods?: string[];
  }>;
};

export type TimeslotActiveDay = {
  day: string;   // "sunday" | "monday" | ... | "saturday"
  status: "on" | "off";
};

export type Timeslot = {
  id: string;
  label: string;
  startTime: string | null;
  endTime: string | null;
  isInstant: boolean;
  extraCharge: number;
  isActive: boolean;
  sortOrder: number;
  orderLimit: number;
  todaysOrderCount: number;
  nextDayOrderCount: number;
  limitedByOrders: boolean;
  activeDays: TimeslotActiveDay[];
};

export type OrderCoupon = {
  couponId: string | null;
  code: string;
  couponTitle: string;
  discountType: string;
  discountValue: number;
  discountAmount: number;
};

export type OrderRequest = {
  id: string;
  orderId?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  fbclid?: string | null;
  customerName: string;
  phone: string;
  deliveryArea: string;
  cityArea?: string | null;
  cityAreaCharge?: number | null;
  address: string;
  items: OrderItem[];
  status: string;
  isDeleted?: boolean;
  notes: string | null;
  voiceNoteId?: string | null;
  createdAt: Date;
  deliveryType?: string | null;
  orderType?: "normal" | "preorder" | null;
  deliveryDate?: string | null;
  timeslotLabel?: string | null;
  instantDeliveryCharge?: number | null;
  slotCharge?: number | null;
  deliveryCharge?: number | null;
  discount?: number | null;
  extraDiscount?: number | null;
  extraDiscountType?: string | null;
  scheduleType?: string | null;
  isExpress?: boolean | null;
  coupon?: OrderCoupon | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  pendingPaymentExpiresAt?: Date | string | null;
  failedPaymentCleanupAt?: Date | string | null;
  payments?: Array<{ mode: string; amount: number; reference?: string; paidAt?: string }> | null;
  paidAmount?: number | null;
  dueAmount?: number | null;
  upiVariant?: string | null;
  superHubId?: string | null;
  subHubId?: string | null;
  subHubName?: string | null;
  phonepeOrderId?: string | null;
  nextDayOrder?: boolean;
};

export const ORDER_NOTE_MAX_LENGTH = 500;
export { ORDER_VOICE_NOTE_MAX_BYTES, ORDER_VOICE_NOTE_MAX_SECONDS } from "./orderVoiceNotes";

export type DeliveryAddressDetail = {
  _id?: string | null;
  name?: string | null;
  phone?: string | null;
  building?: string | null;
  street?: string | null;
  area?: string | null;
  cityArea?: string | null;
  city?: string | null;
  pincode?: string | null;
  type?: string | null;
  label?: string | null;
  instructions?: string | null;
  latitude?: number;
  longitude?: number;
};

export type InsertOrderRequest = {
  orderId?: string | null;
  customerId?: string | null;
  customerName: string;
  phone: string;
  email?: string | null;
  deliveryArea: string;
  cityArea?: string | null;
  cityAreaCharge?: number | null;
  address: string;
  deliveryAddressDetail?: DeliveryAddressDetail | null;
  items: OrderItem[];
  subtotal?: number | null;
  discount?: number | null;
  slotCharge?: number | null;
  deliveryCharge?: number | null;
  total?: number | null;
  notes?: string | null;
  voiceNoteId?: string | null;
  source?: string | null;
  hubDbName?: string | null;
  deliveryType?: string | null;
  orderType?: "normal" | "preorder" | null;
  scheduleType?: string | null;
  timeslotId?: string | null;
  timeslotLabel?: string | null;
  timeslotStart?: string | null;
  timeslotEnd?: string | null;
  deliveryDate?: string | null;
  couponCode?: string | null;
  discountAmount?: number | null;
  paymentMode?: string | null;
  upiVariant?: string | null;
  walletAmountUsed?: number | null;
  payments?: Array<{ mode: string; amount: number; reference?: string; paidAt?: string }> | null;
  paidAmount?: number | null;
  dueAmount?: number | null;
  paymentStatus?: string | null;
  pendingPaymentExpiresAt?: Date | string | null;
  superHubId?: string | null;
  subHubId?: string | null;
  subHubName?: string | null;
  razorpayOrderId?: string | null;
  phonepeOrderId?: string | null;
  nextDayOrder?: boolean;
};

export type InventoryBatch = {
  id: string;
  quantity: number;
  shelfLifeDays: number;
  entryDate: Date;
  expiryDate: Date | null;
  remainingTime: string | null;
};

export const insertInventoryBatchSchema = z.object({
  quantity: z.number().min(1, "Quantity must be at least 1"),
  shelfLifeDays: z.number().min(0.5, "Shelf life must be at least 0.5 days"),
});

export const insertProductSchema = z.object({
  name: z.string().min(1, "Name is required"),
  category: z.string().min(1, "Category is required"),
  subCategory: z.string().nullable().optional(),
  status: z.string().optional(),
  limitedStockNote: z.string().nullable().optional(),
  price: z.number().nullable().optional(),
  originalPrice: z.number().nullable().optional(),
  unit: z.string().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  sectionId: z.union([z.string(), z.array(z.string())]).nullable().optional(),
  description: z.string().nullable().optional(),
  grossWeight: z.string().nullable().optional(),
  netWeight: z.string().nullable().optional(),
  pieces: z.string().nullable().optional(),
  serves: z.string().nullable().optional(),
  quantity: z.number().nullable().optional(),
  preorderMode: z.enum(["normal", "preorder_only", "normal_and_preorder"]).optional(),
  preorderAvailability: z.object({
    type: z.enum(PREORDER_AVAILABILITY_TYPES),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    timeslotIdsByWeekday: z.record(z.string(), z.array(z.string())).optional(),
  }).nullable().optional(),
  recipes: z.array(z.object({
    title: z.string(),
    description: z.string(),
    image: z.string().optional().default(""),
    totalTime: z.string().optional().default(""),
    prepTime: z.string().optional().default(""),
    cookTime: z.string().optional().default(""),
    servings: z.number().optional().default(2),
    difficulty: z.string().optional().default("Medium"),
    ingredients: z.array(z.string()).optional().default([]),
    method: z.array(z.string()).optional().default([]),
  })).optional(),
});

export const insertSectionSchema = z.object({
  title: z.string().min(1, "Title is required"),
  type: z.enum(["products", "combos", "preorder", "offer_bulk"]).optional(),
  sortOrder: z.number().optional(),
  isActive: z.boolean().optional(),
});

const deliveryAddressDetailSchema = z.object({
  _id: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  building: z.string().nullable().optional(),
  street: z.string().nullable().optional(),
  area: z.string().nullable().optional(),
  cityArea: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  pincode: z.string().regex(/^\d{6}$/, "Pincode must contain exactly 6 digits"),
  type: z.string().nullable().optional(),
  label: z.string().nullable().optional(),
  instructions: z.string().nullable().optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
}).superRefine((address, context) => {
  if ((address.latitude === undefined) !== (address.longitude === undefined)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["latitude"],
      message: "Latitude and longitude must be provided together.",
    });
  }
});

export const insertOrderRequestSchema = z.object({
  customerName: z.string().min(1, "Name is required"),
  phone: z.string().min(1, "Phone is required"),
  email: z.string().nullable().optional(),
  customerId: z.string().nullable().optional(),
  deliveryArea: z.string().min(1, "Delivery area is required"),
  cityArea: z.string().nullable().optional(),
  cityAreaCharge: z.number().nullable().optional(),
  address: z.string().min(1, "Address is required"),
  deliveryAddressDetail: deliveryAddressDetailSchema.nullable().optional(),
  items: z.array(z.object({
    productId: z.string(),
    quantity: z.number().min(1),
    name: z.string(),
    price: z.number().nullable(),
    basePrice: z.number().nullable().optional(),
    cityArea: z.string().nullable().optional(),
    cityAreaCharge: z.number().nullable().optional(),
    unit: z.string().nullable().optional(),
    weightKgPerUnit: z.number().positive().nullable().optional(),
    weightMinKgPerUnit: z.number().positive().nullable().optional(),
    weightMaxKgPerUnit: z.number().positive().nullable().optional(),
    fishBatchId: z.string().nullable().optional(),
    fishWeightKg: z.number().positive().nullable().optional(),
    bulkOptionId: z.string().nullable().optional(),
    inventoryBatchId: z.string().nullable().optional(),
    batchNumber: z.string().nullable().optional(),
    pieces: z.string().nullable().optional(),
    serves: z.string().nullable().optional(),
    imageUrl: z.string().nullable().optional(),
    cuttingMethods: z.array(z.string().trim().min(1)).max(1, "Choose one cutting method").optional(),
    offerId: z.string().nullable().optional(),
    offerName: z.string().nullable().optional(),
    offerSectionId: z.string().nullable().optional(),
    offerSectionTitle: z.string().nullable().optional(),
    offerCatalogPrice: z.number().finite().min(0).nullable().optional(),
    offerEffectivePrice: z.number().finite().min(0).nullable().optional(),
    offerIsFree: z.boolean().optional(),
    offerWeightOptionId: z.string().nullable().optional(),
    offerWeightOption: z.object({
      id: z.string(),
      weight: z.string(),
      price: z.number().finite().min(0),
      pieces: z.string().nullable(),
      serves: z.string().nullable(),
    }).nullable().optional(),
    offerCuttingOptionId: z.string().nullable().optional(),
    offerCuttingOption: z.object({
      id: z.string(),
      name: z.string(),
      price: z.number().finite().min(0),
    }).nullable().optional(),
    addOns: z.array(z.object({
      addOnProductId: z.string().min(1),
      isAddOn: z.boolean().optional(),
      quantity: z.number().int().min(1),
      name: z.string().min(1).optional(),
      price: z.number().finite().min(0).optional(),
      weight: z.string().nullable().optional(),
      unit: z.string().nullable().optional(),
      description: z.string().nullable().optional(),
      imageUrl: z.string().nullable().optional(),
    })).optional(),
    comboIncludes: z.array(z.object({
      productId: z.string(),
      label: z.string(),
      quantity: z.number().positive().default(1),
      cuttingMethods: z.array(z.string().trim().min(1)).max(1, "Choose one cutting method").optional(),
    })).optional(),
  })).min(1, "At least one item is required"),
  subtotal: z.number().nullable().optional(),
  discount: z.number().nullable().optional(),
  slotCharge: z.number().nullable().optional(),
  deliveryCharge: z.number().nullable().optional(),
  total: z.number().nullable().optional(),
  notes: z.string().trim().max(ORDER_NOTE_MAX_LENGTH).nullable().optional(),
  voiceNoteId: z.string().uuid().nullable().optional(),
  source: z.string().nullable().optional(),
  attribution: z.object({
    utm_source: z.string().max(100).optional(),
    utm_medium: z.string().max(100).optional(),
    utm_campaign: z.string().max(150).optional(),
    utm_content: z.string().max(150).optional(),
    fbclid: z.string().max(255).optional(),
    ts: z.number().finite(),
  }).optional(),
  hubDbName: z.string().nullable().optional(),
  deliveryType: z.string().nullable().optional(),
  scheduleType: z.string().nullable().optional(),
  timeslotId: z.string().nullable().optional(),
  timeslotLabel: z.string().nullable().optional(),
  timeslotStart: z.string().nullable().optional(),
  timeslotEnd: z.string().nullable().optional(),
  deliveryDate: z.string().nullable().optional(),
  nextDayOrder: z.boolean().optional(),
  orderType: z.enum(["normal", "preorder"]).nullable().optional(),
  instantDeliveryCharge: z.number().nullable().optional(),
  couponCode: z.string().nullable().optional(),
  discountAmount: z.number().nullable().optional(),
  paymentMethod: z.string().nullable().optional(),
  paymentMode: z.string().nullable().optional(),
  upiVariant: z.string().nullable().optional(),
  walletAmountUsed: z.number().nullable().optional(),
  payments: z.array(z.object({
    mode: z.string(),
    amount: z.number(),
    reference: z.string().optional(),
    paidAt: z.string().optional(),
  })).nullable().optional(),
  paidAmount: z.number().nullable().optional(),
  dueAmount: z.number().nullable().optional(),
  paymentStatus: z.string().nullable().optional(),
  razorpayOrderId: z.string().nullable().optional(),
  phonepeOrderId: z.string().nullable().optional(),
});

export const insertUserSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export type SubCategory = {
  name: string;
  imageUrl: string | null;
};

export type Category = {
  id: string;
  name: string;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  subCategories: SubCategory[];
};

export type InsertCategory = {
  name: string;
  imageUrl?: string | null;
  sortOrder?: number;
  isActive?: boolean;
  subCategories?: SubCategory[];
};

export const insertCategorySchema = z.object({
  name: z.string().min(1, "Name is required"),
  imageUrl: z.string().nullable().optional(),
  sortOrder: z.number().optional(),
  isActive: z.boolean().optional(),
  subCategories: z.array(z.object({
    name: z.string().min(1),
    imageUrl: z.string().nullable().optional(),
  })).optional(),
});

export type CustomerAddress = {
  id: string;
  name: string;
  phone: string;
  building: string;
  street: string;
  area: string;
  cityArea?: string;
  city?: string;
  pincode: string;
  type: "house" | "office" | "other";
  label: string;
  instructions: string;
  latitude?: number;
  longitude?: number;
};

export type EmbeddedOrder = {
  orderId: string;
  customerName: string;
  phone: string;
  deliveryArea: string;
  address: string;
  items: OrderItem[];
  status: string;
  notes: string | null;
  total: number | null;
  placedAt: Date;
  updatedAt: Date;
};

export type Customer = {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  dateOfBirth: string | null;
  addresses: CustomerAddress[];
  orders: EmbeddedOrder[];
  walletBalance: number;
  createdAt: Date;
  updatedAt: Date;
};

export type InsertCustomer = {
  phone: string;
  name?: string | null;
  email?: string | null;
  dateOfBirth?: string | null;
};

export type UpdateCustomer = {
  name?: string | null;
  email?: string | null;
  dateOfBirth?: string | null;
};

const customerAddressFieldsSchema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().min(1, "Phone is required"),
  building: z.string().min(1, "Building is required"),
  street: z.string().optional().default(""),
  area: z.string().min(1, "Area is required"),
  cityArea: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  pincode: z.string().regex(/^\d{6}$/, "Pincode must contain exactly 6 digits"),
  type: z.enum(["house", "office", "other"]).optional().default("house"),
  label: z.string().optional().default("Home"),
  instructions: z.string().optional().default(""),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
});

export const insertCustomerAddressSchema = customerAddressFieldsSchema.superRefine((address, context) => {
  if ((address.latitude === undefined) !== (address.longitude === undefined)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["latitude"],
      message: "Latitude and longitude must be provided together.",
    });
  }
});

export const updateCustomerAddressSchema = customerAddressFieldsSchema
  .partial()
  .extend({
    latitude: z.number().finite().min(-90).max(90).nullable().optional(),
    longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  })
  .superRefine((address, context) => {
    const noCoordinates = address.latitude === undefined && address.longitude === undefined;
    const clearCoordinates = address.latitude === null && address.longitude === null;
    const validPair = typeof address.latitude === "number" && typeof address.longitude === "number";
    if (!noCoordinates && !clearCoordinates && !validPair) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["latitude"],
        message: "Latitude and longitude must be provided together.",
      });
    }
  });

export type UpdateCustomerAddress = z.infer<typeof updateCustomerAddressSchema>;

export const updateCustomerSchema = z.object({
  name: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  dateOfBirth: z.string().nullable().optional(),
});

export type ComboItem = {
  productId: string;
  label: string;
  quantity: number;
};

export type NutritionItem = {
  label: string;
  value: string;
  icon: string;
};

export type Combo = {
  id: string;
  name: string;
  description: string | null;
  fullDescription: string | null;
  serves: string | null;
  weight: string | null;
  imageUrl: string | null;
  discountedPrice: number;
  originalPrice: number;
  discount: number;
  includes: ComboItem[];
  tags: string[];
  nutrition: NutritionItem[];
  isActive: boolean;
  sortOrder: number;
};

export type InsertCombo = {
  name: string;
  description?: string | null;
  fullDescription?: string | null;
  serves?: string | null;
  weight?: string | null;
  imageUrl?: string | null;
  discountedPrice: number;
  originalPrice: number;
  discount?: number;
  includes?: ComboItem[];
  tags?: string[];
  nutrition?: NutritionItem[];
  isActive?: boolean;
  sortOrder?: number;
};

export const insertComboSchema = z.object({
  name: z.string().min(1, "Name is required"),
  description: z.string().nullable().optional(),
  fullDescription: z.string().nullable().optional(),
  serves: z.string().nullable().optional(),
  weight: z.string().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  discountedPrice: z.number().min(0),
  originalPrice: z.number().min(0),
  discount: z.number().optional(),
  includes: z.array(z.object({ productId: z.string(), label: z.string() })).optional(),
  tags: z.array(z.string()).optional(),
  nutrition: z.array(z.object({ label: z.string(), value: z.string(), icon: z.string() })).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().optional(),
});

export type CarouselSlide = {
  id: string;
  imageUrl: string;
  title: string | null;
  linkUrl: string | null;
  order: number;
  isActive: boolean;
};

export type InsertCarouselSlide = {
  imageUrl: string;
  title?: string | null;
  linkUrl?: string | null;
  order?: number;
  isActive?: boolean;
};

export const insertCarouselSlideSchema = z.object({
  imageUrl: z.string().min(1, "Image URL is required"),
  title: z.string().nullable().optional(),
  linkUrl: z.string().nullable().optional(),
  order: z.number().optional(),
  isActive: z.boolean().optional(),
});

export type CreateProductRequest = InsertProduct;
export type CreateOrderRequest = InsertOrderRequest;
export type UpdateOrderStatusRequest = { status: string };
