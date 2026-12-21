import { createHash } from "crypto";

export const ONLINE_PAYMENT_PENDING_WINDOW_MS = 10 * 60 * 1000;
export const FAILED_PAYMENT_CLEANUP_GRACE_MS = 2 * 60 * 1000;

export function isDefinitiveProviderFailure(status: unknown): boolean {
  return ["FAILED", "EXPIRED", "CANCELLED", "DECLINED"].includes(String(status ?? "").toUpperCase());
}

export function isValidClientAttemptId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,100}$/.test(value);
}

export function createPaymentAttemptFingerprint(amountPaise: number, payload: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify({ amountPaise, payload }))
    .digest("hex");
}

export function createPendingPaymentExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + ONLINE_PAYMENT_PENDING_WINDOW_MS);
}

export function createFailedPaymentCleanupAt(failedAt: Date): Date {
  return new Date(failedAt.getTime() + FAILED_PAYMENT_CLEANUP_GRACE_MS);
}

export function canCompletePendingPayment(
  order: { paymentStatus?: unknown; pendingPaymentExpiresAt?: Date | string | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!order || order.paymentStatus !== "pending" || !order.pendingPaymentExpiresAt) return false;
  const expiresAt = order.pendingPaymentExpiresAt instanceof Date
    ? order.pendingPaymentExpiresAt.getTime()
    : new Date(order.pendingPaymentExpiresAt).getTime();
  return Number.isFinite(expiresAt) && now.getTime() < expiresAt;
}

export type PaymentAttemptReuseDecision =
  | "reuse"
  | "payload_mismatch"
  | "still_preparing"
  | "terminal";

export function evaluatePaymentAttemptReuse({
  storedPayloadHash,
  requestedPayloadHash,
  providerOrderReady,
  finalizationStatus,
  order,
  now = new Date(),
}: {
  storedPayloadHash?: string | null;
  requestedPayloadHash: string;
  providerOrderReady: boolean;
  finalizationStatus?: string | null;
  order?: { paymentStatus?: unknown; pendingPaymentExpiresAt?: Date | string | null } | null;
  now?: Date;
}): PaymentAttemptReuseDecision {
  if (storedPayloadHash !== requestedPayloadHash) return "payload_mismatch";
  if (
    !providerOrderReady ||
    finalizationStatus === "initiating" ||
    finalizationStatus === "processing"
  ) return "still_preparing";
  if (
    !["pending", "retryable"].includes(String(finalizationStatus ?? "")) ||
    !canCompletePendingPayment(order, now)
  ) {
    return "terminal";
  }
  return "reuse";
}
