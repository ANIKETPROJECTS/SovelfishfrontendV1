export const ONLINE_PAYMENT_PENDING_WINDOW_MS = 10 * 60 * 1000;
export const FAILED_PAYMENT_CLEANUP_GRACE_MS = 2 * 60 * 1000;

export function createPendingPaymentExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + ONLINE_PAYMENT_PENDING_WINDOW_MS);
}

export function createFailedPaymentCleanupAt(failedAt: Date): Date {
  return new Date(failedAt.getTime() + FAILED_PAYMENT_CLEANUP_GRACE_MS);
}

export function canCompletePendingPayment(
  order: { paymentStatus?: unknown; pendingPaymentExpiresAt?: Date | string | null },
  now: Date = new Date(),
): boolean {
  if (order.paymentStatus !== "pending" || !order.pendingPaymentExpiresAt) return false;
  const expiresAt = order.pendingPaymentExpiresAt instanceof Date
    ? order.pendingPaymentExpiresAt.getTime()
    : new Date(order.pendingPaymentExpiresAt).getTime();
  return Number.isFinite(expiresAt) && now.getTime() < expiresAt;
}
