---
name: Temporary guest checkout
description: Temporary sign-in/checkout scope while the client awaits WhatsApp OTP approval.
---

Guest ordering is a temporary bridge while the client’s Meta WhatsApp OTP approval is pending. Customers may enter delivery details and order without accessing an account; entering a phone number alone must never authenticate a customer or expose saved account data. While guest mode is enabled, hide profile and order-history entry points from signed-out visitors and redirect their direct account-page visits. Preserve those pages for a customer who already has a verified session.

**Why:** the user wants ordering to continue while preventing anyone from signing into another customer’s account with only that customer’s number, while retaining access for customers already verified.

**How to apply:** When the user confirms Meta WhatsApp approval is ready, restore verified OTP sign-in and disable guest checkout. Restore profile/order-history links and routes at that time; keep the OTP implementation available for reactivation.
