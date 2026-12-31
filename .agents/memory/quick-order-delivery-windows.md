---
name: Quick Order delivery windows
description: Customer-facing delivery promises for paid Quick Orders.
---

Quick Orders placed before 5 PM India time are expected within one hour. Orders placed after 5 PM India time are scheduled for next-day delivery between 9:00 and 10:00 AM.

**Why:** The receipt must reflect the actual checkout schedule and the user's stated delivery policy.

**How to apply:** Use the server-calculated `nextDayOrder` value to select the receipt promise; do not infer the cutoff from the customer's device clock.
