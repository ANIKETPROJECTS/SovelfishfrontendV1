import { OtpRateLimitModel } from "./adminDb";
import { checkOtpRateBuckets, otpRateLimitBuckets, type OtpRateLimitAction } from "./otpRateLimitPolicy";

/** MongoDB counters apply across processes and fail closed if the DB is unavailable. */
export async function allowOtpAttempt(action: OtpRateLimitAction, phone: string, ip: string) {
  return checkOtpRateBuckets(otpRateLimitBuckets(action, phone, ip), async (bucket) => {
    let count: number;
    try {
      const result = await OtpRateLimitModel.findOneAndUpdate(
        { _id: bucket.id },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: bucket.expiresAt } },
        { upsert: true, new: true },
      ).lean();
      count = result!.count;
    } catch (error: any) {
      // Concurrent first requests can race the unique _id insert.
      if (error?.code !== 11000) throw error;
      const result = await OtpRateLimitModel.findByIdAndUpdate(
        bucket.id, { $inc: { count: 1 } }, { new: true },
      ).lean();
      if (!result) throw error;
      count = result.count;
    }
    return count;
  });
}
