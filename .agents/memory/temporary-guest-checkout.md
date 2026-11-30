---
name: Temporary guest checkout
description: Temporary sign-in/checkout scope while the client awaits WhatsApp OTP approval.
---

Guest ordering is a temporary bridge while the client’s Meta WhatsApp OTP approval is pending. Customers may enter delivery details and order without accessing an account; entering a phone number alone must never authenticate a customer or expose saved account data. While guest mode is enabled, hide profile and order-history entry points and redirect direct account-page visits.

**Why:** the user wants ordering to continue while preventing anyone from signing into another customer’s account with only that customer’s number.

**How to apply:** When the user confirms Meta WhatsApp approval is ready, restore verified OTP sign-in and disable guest checkout. Restore profile/order-history links and routes at that time; keep the OTP implementation available for reactivation.
