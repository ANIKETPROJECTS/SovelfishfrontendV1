import { createHash } from "crypto";

export type OtpRateLimitAction = "request" | "verify";
export type OtpRateBucket = { id: string; expiresAt: Date; limit: number };

export function otpRateLimitBuckets(action: OtpRateLimitAction, phone: string, ip: string, now = Date.now()): OtpRateBucket[] {
  const windowMs = action === "request" ? 10 * 60_000 : 15 * 60_000;
  const window = Math.floor(now / windowMs);
  const expiresAt = new Date((window + 1) * windowMs);
  return [
    { identity: phone, scope: "phone", limit: action === "request" ? 3 : 5 },
    { identity: ip, scope: "ip", limit: action === "request" ? 15 : 30 },
  ].map(({ identity, scope, limit }) => ({
    id: `${action}:${scope}:${window}:${createHash("sha256").update(identity).digest("hex")}`,
    expiresAt,
    limit,
  }));
}

export async function checkOtpRateBuckets(
  buckets: OtpRateBucket[],
  increment: (bucket: OtpRateBucket) => Promise<number>,
): Promise<boolean> {
  for (const bucket of buckets) {
    if (await increment(bucket) > bucket.limit) return false;
  }
  return true;
}
