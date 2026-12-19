import assert from "node:assert/strict";
import test from "node:test";
import { checkOtpRateBuckets, otpRateLimitBuckets } from "./otpRateLimitPolicy";

test("request limits apply per phone across IPs and reset in the next window", async () => {
  const counts = new Map<string, number>();
  const increment = async ({ id }: { id: string }) => {
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    return count;
  };
  for (let i = 0; i < 3; i++) {
    assert.equal(await checkOtpRateBuckets(otpRateLimitBuckets("request", "1234567890", `ip${i}`, 1000), increment), true);
  }
  assert.equal(await checkOtpRateBuckets(otpRateLimitBuckets("request", "1234567890", "ip4", 1000), increment), false);
  assert.equal(await checkOtpRateBuckets(otpRateLimitBuckets("request", "1234567890", "ip4", 600_000), increment), true);
});

test("verification limits apply per phone and fail closed on storage errors", async () => {
  const counts = new Map<string, number>();
  const increment = async ({ id }: { id: string }) => {
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    return count;
  };
  const buckets = otpRateLimitBuckets("verify", "1234567890", "ip", 1000);
  for (let i = 0; i < 5; i++) assert.equal(await checkOtpRateBuckets(buckets, increment), true);
  assert.equal(await checkOtpRateBuckets(buckets, increment), false);
  await assert.rejects(checkOtpRateBuckets(buckets, async () => { throw new Error("DB unavailable"); }));
  assert.ok(!buckets.some((bucket) => bucket.id.includes("1234567890")));
});

test("IP limits apply across different phones", async () => {
  const counts = new Map<string, number>();
  const increment = async ({ id }: { id: string }) => {
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    return count;
  };
  for (let i = 0; i < 15; i++) {
    assert.equal(await checkOtpRateBuckets(otpRateLimitBuckets("request", `phone${i}`, "ip", 1000), increment), true);
  }
  assert.equal(await checkOtpRateBuckets(otpRateLimitBuckets("request", "phone15", "ip", 1000), increment), false);
});
