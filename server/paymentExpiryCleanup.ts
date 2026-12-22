type PendingCheckoutModel = {
  deleteMany(filter: Record<string, unknown>): Promise<unknown>;
  updateMany(filter: Record<string, unknown>, update: Record<string, unknown>): Promise<unknown>;
};

export type PaymentExpiryCleanupModels = {
  PendingCheckoutModel: PendingCheckoutModel;
  PhonePePendingCheckoutModel: PendingCheckoutModel;
};

/**
 * Expire temporary payment attempts without deleting or modifying saved orders.
 * Admin owns moving expired/failed storefront orders into its Deleted section.
 */
export async function cleanupExpiredPaymentRecords(
  models: PaymentExpiryCleanupModels,
  now = new Date(),
): Promise<void> {
  const abandonedInitializationCutoff = new Date(now.getTime() - 2 * 60 * 1000);

  await models.PendingCheckoutModel.deleteMany({
    razorpayOrderId: /^RZP_INIT_/,
    finalizationStatus: "initiating",
    createdAt: { $lte: abandonedInitializationCutoff },
  });
  await models.PhonePePendingCheckoutModel.deleteMany({
    status: "initiating",
    createdAt: { $lte: abandonedInitializationCutoff },
  });

  await models.PendingCheckoutModel.updateMany(
    {
      pendingPaymentExpiresAt: { $lte: now },
      finalizationStatus: { $in: ["pending", "retryable", "processing"] },
    },
    {
      $set: {
        finalizationStatus: "expired",
        lastFinalizationError: "Payment window expired.",
        finalizationLockAt: null,
      },
    },
  );
  await models.PhonePePendingCheckoutModel.updateMany(
    {
      pendingPaymentExpiresAt: { $lte: now },
      finalizationStatus: { $in: ["pending", "retryable", "processing"] },
    },
    {
      $set: {
        status: "expired",
        finalizationStatus: "expired",
        finalizationLockAt: null,
        updatedAt: now,
      },
    },
  );
}
