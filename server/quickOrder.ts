import { createHmac, timingSafeEqual } from "crypto";
import { z } from "zod";

const quickOrderItemSchema = z.object({
  optionKey: z.string().trim().min(1).max(200),
  quantity: z.number().int().min(1),
  cuttingMethods: z.array(z.string().trim().min(1).max(80)).max(1).optional(),
}).strict();

const quickOrderAddressDetailSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(1).max(40),
  building: z.string().trim().min(1).max(240),
  street: z.string().trim().max(300),
  area: z.string().trim().min(1).max(160),
  cityArea: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(120),
  pincode: z.string().regex(/^\d{6}$/),
  type: z.enum(["house", "office", "other"]),
  label: z.string().trim().min(1).max(80),
  instructions: z.string().trim().max(500),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
}).strict();

export const quickOrderCheckoutRequestSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(1).max(40),
    email: z.string().trim().max(254).optional().default(""),
    address: z.string().trim().min(1).max(600),
    cityArea: z.string().trim().min(1).max(120),
    deliveryAddressDetail: quickOrderAddressDetailSchema,
  }).strict(),
  items: z.array(quickOrderItemSchema).min(1).max(30),
}).strict().superRefine((request, context) => {
  const optionKeys = request.items.map((item) => item.optionKey);
  if (new Set(optionKeys).size !== optionKeys.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["items"],
      message: "Each product option can only appear once.",
    });
  }
});

export const quickOrderPaymentVerificationSchema = z.object({
  razorpay_order_id: z.string().trim().min(1).max(80),
  razorpay_payment_id: z.string().trim().min(1).max(80),
  razorpay_signature: z.string().trim().regex(/^[a-f\d]{64}$/i),
}).strict();

export type QuickOrderCheckoutRequest = z.infer<typeof quickOrderCheckoutRequestSchema>;

export type QuickOrderOptionKey = {
  productId: string;
  kind: "standard" | "fish" | "bulk";
  variantId?: string;
};

export function buildQuickOrderVariantOrderFields(variant: {
  batchId?: string | null;
  batchNumber?: string | null;
  optionId?: string | null;
  weightKg: number;
  minWeightKg?: number | null;
  maxWeightKg?: number | null;
  pieces?: string | null;
  serves?: string | null;
}): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    pieces: variant.pieces == null ? null : String(variant.pieces),
    serves: variant.serves == null ? null : String(variant.serves),
  };

  if (variant.batchId) {
    fields.fishBatchId = String(variant.batchId);
    fields.fishWeightKg = Number(variant.weightKg);
    fields.inventoryBatchId = String(variant.batchId);
    if (variant.batchNumber != null) fields.batchNumber = String(variant.batchNumber);
    return fields;
  }

  if (variant.optionId) {
    fields.weightKgPerUnit = Number(variant.weightKg);
    if (variant.minWeightKg != null) {
      fields.weightMinKgPerUnit = Number(variant.minWeightKg);
    }
    if (variant.maxWeightKg != null) {
      fields.weightMaxKgPerUnit = Number(variant.maxWeightKg);
    }
    fields.bulkOptionId = String(variant.optionId);
    return fields;
  }

  throw new Error("Quick Order variant has no batch or option identifier.");
}

export function buildQuickOrderOptionKey(
  productId: string,
  kind: QuickOrderOptionKey["kind"],
  variantId?: string,
): string {
  if (kind === "standard") return productId;
  if (!variantId) throw new Error("A variant key is required.");
  return `${productId}::${kind}:${variantId}`;
}

export function parseQuickOrderOptionKey(value: unknown): QuickOrderOptionKey | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^([a-f\d]{24})(?:::(fish|bulk):(.+))?$/i);
  if (!match) return null;
  const productId = match[1].toLowerCase();
  if (!match[2]) return { productId, kind: "standard" };
  return {
    productId,
    kind: match[2] as "fish" | "bulk",
    variantId: match[3],
  };
}

export function verifyQuickOrderRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string,
): boolean {
  if (!orderId || !paymentId || !/^[a-f\d]{64}$/i.test(signature) || !keySecret) return false;
  const expected = createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
