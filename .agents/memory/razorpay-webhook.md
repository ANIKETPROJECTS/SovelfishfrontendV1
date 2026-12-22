---
name: Razorpay payment finalization
description: Safe browser, webhook, and reconciliation recovery for captured Razorpay checkouts.
---

## Payment invariant

Only a server-verified Razorpay payment with `status: "captured"` counts as paid. Confirm the payment belongs to the submitted Razorpay order and that its captured amount/currency match the persisted checkout before creating or repairing an order. `authorized` is not captured.

## Recovery and idempotency

- Persist the complete checkout payload and expected Razorpay amount before returning the payment order to the browser. Fail closed if that recovery record cannot be saved.
- Browser callbacks, signed `payment.captured` webhooks, and production reconciliation must use the same finalizer.
- Serialize finalization with a database lease. Look up by Razorpay order/payment reference first and repair an existing FTW order instead of creating another.
- The pending-checkout record has a 24-hour TTL, aligned with Razorpay's webhook retry window. Reconciliation may finalize a verified capture only while its online order is still pending and inside the server-generated 10-minute payment window.
- Client retries may repeat finalization safely; the Razorpay order ID is unique on storefront orders.

## Persisted completion check

Do not acknowledge a captured payment as finalized based only on a successful HTTP response or an assigned order number. Re-read the order and require `paymentStatus: "completed"` or `"paid"` before marking the pending-checkout record finalized. If capture is verified but the same existing order remains pending, repair its payment fields from the verified provider data and flag the order for Admin review.

**Why:** A success screen can otherwise appear while the customer’s invoice still says payment pending.

**How to apply:** Make the server’s persisted order state authoritative for success callbacks, webhooks, and recovery jobs. Never create a second order for a payment that already has a provisional FTW order.

## Inventory ownership and payment recovery

The Admin panel owns inventory deduction for every storefront order. Storefront order creation must validate stock where safe, never decrement hub stock, and always save `inventoryDeducted: false`. If stock changes after Razorpay capture, persist the paid order and set `inventoryReviewRequired` so Admin can resolve it.

**Why:** Deducting in both the storefront and Admin can reduce stock twice. A captured payment is irreversible from the storefront's perspective, so a late stock shortage must remain visible as an order for Admin review.

**How to apply:** Keep stock checks before payment and for unpaid order creation. Never reject an already captured payment solely because stock changed afterward; persist it for Admin review without changing inventory.

## Historical checkout safety

Only pending checkouts explicitly marked eligible by the new checkout flow may be auto-reconciled. Legacy records without that marker require manual review, even when Razorpay confirms capture. Existing FTW orders may be repaired, but an absent order must not be auto-created for a legacy record.

**Why:** A historical captured checkout was followed by a manual FTS order for the same basket and amount. Automatic backfill could cause duplicate fulfillment.

**How to apply:** Before any production backfill of a legacy payment, inspect Admin orders for a manual replacement and get operator confirmation. Do not mutate production order data during code verification.

## Webhook setup

`POST /api/webhooks/razorpay` verifies `X-Razorpay-Signature` with `RAZORPAY_WEBHOOK_SECRET` and the raw request body, and processes only `payment.captured`. Return retryable 5xx responses for transient finalization failures; acknowledge unrelated events and manual-review cases.

In Razorpay Dashboard → Settings → Webhooks, configure the published URL ending in `/api/webhooks/razorpay`, select `payment.captured`, and store the webhook secret in Replit Secrets.

## Online payment expiry and terminal states

- Create a pending customer order before exposing either provider's checkout UI. Set its expiry on the server to 10 minutes from order creation; the customer and Admin read that same timestamp.
- Only a provider-verified capture for the correct order and amount may complete an order, and only while the order is pending and before expiry.
- Mark failed only after a definitive provider failure. A closed modal, timeout, missing response, or delayed status stays pending until a definitive result or server expiry.
- Failed is terminal: a later success must never revive a failed, expired, or deleted order.
- Keep saved failed and expired FTW orders in the shared orders database. The storefront worker may expire temporary Razorpay/PhonePe checkout records, but Admin owns moving saved orders into its Deleted section.
- Do not define TTL indexes on saved-order expiry fields. Run the idempotent index migration to drop only `expire_pending_razorpay_orders` and `expire_failed_online_orders`; Mongoose must not recreate them.
- A browser countdown is display-only. The server owns payment-state transitions; Admin owns saved-order timeout cleanup.

**Why:** Payment state must stay consistent across provider delays, customer refreshes, and Admin views. Saved orders must remain available for Admin review instead of disappearing through a storefront worker or MongoDB TTL index.

**How to apply:** Keep retries idempotent within the same live attempt. Require a new checkout after a failed or expired attempt, never let browser lifecycle signals decide payment state, and leave saved-order deletion to Admin.