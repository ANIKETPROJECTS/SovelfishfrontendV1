---
name: Preorder date eligibility
description: Preorder checkout uses product schedules to choose an eligible future date, without requiring a delivery timeslot.
---

Preorder carts default to the first future date allowed by every cart product; unavailable dates are disabled. Product schedules support all dates, weekdays, and inclusive date ranges with optional weekday restrictions inside the range. Checkout does not request or require delivery timeslots. Normal delivery orders use automatic next-day scheduling after 5:00 PM Asia/Kolkata; customers do not choose a next-day toggle.

**Why:** Preorder eligibility remains product-driven. On 2026-11-13, the user requested automatic next-day scheduling for normal delivery orders while keeping preorder date selection.

**How to apply:** Preserve preorder intent on cart items added from preorder sections, normalize external-admin payloads where `type: "all"` may coexist with restrictive weekdays/date fields, show each product's friendly availability label, disable dates that fail any product schedule, send `orderType: "preorder"` with the selected `deliveryDate`, and validate current product schedules server-side. Normal delivery uses the shared 5:00 PM cutoff helper; compute and persist `deliveryDate` plus `nextDayOrder` at payment initiation, and let trusted payment finalizers reuse that frozen schedule across retries and midnight. Preserve explicit future dates, takeaway, and custom scheduled orders.

When catalog schedule changes make a saved preorder date invalid, keep the customer's selected date visible, explain the conflict, and require them to choose another eligible date; never silently replace it.

**Why:** The uploaded preorder requirements explicitly require revalidation without changing a customer's saved delivery choice behind their back.

**How to apply:** Recheck eligibility after cart edits and against live catalog data at checkout and payment initiation; block submission until the customer selects a valid shared date.

Preorder listings show every active, non-expired product regardless of current stock or normal/preorder sales mode. Never show combos or sold-out/unavailable labels in preorder. Only products configured for bulk-by-kg may expose preorder weight choices; whole fish and other per-piece products are ordered as units, without a customer-facing weight selector. Preserve the existing per-fish price calculation using saved fish weight and per-kg rate, snapshot bulk options, and never deduct current inventory for preorder orders. Normal checkout still enforces stock and sales-mode restrictions.

**Why:** The user explicitly requested preordering across the active catalog, including zero-stock items, clarified that weight selection belongs only to bulk-by-kg products, and said preorder must be product-only without availability labels.

**How to apply:** Keep preorder listings on the dedicated `/preorder` page only, separate from regular home and category ordering pages. Keep product cards, cart state, and checkout aligned on the preorder distinction; verify bulk options and saved per-kilogram rates while treating each individual fish as one unit.