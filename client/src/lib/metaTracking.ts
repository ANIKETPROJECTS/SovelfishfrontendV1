const ATTRIBUTION_KEY = "fsx_attr";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const limits = { utm_source: 100, utm_medium: 100, utm_campaign: 150, utm_content: 150, fbclid: 255 } as const;

export function captureAttribution(search = window.location.search) {
  const params = new URLSearchParams(search);
  const fields: Record<string, string | number> = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = params.get(key)?.trim();
    if (value) fields[key] = value.slice(0, limit);
  }
  if (!Object.keys(fields).length) return;
  try { localStorage.setItem(ATTRIBUTION_KEY, JSON.stringify({ ...fields, ts: Date.now() })); } catch { /* storage is optional */ }
}

export function getAttribution(): Record<string, string | number> | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(ATTRIBUTION_KEY) || "{}");
    if (!Number.isFinite(data.ts) || data.ts > Date.now() || Date.now() - data.ts > MAX_AGE) return undefined;
    const result: Record<string, string | number> = { ts: data.ts };
    for (const [key, limit] of Object.entries(limits)) {
      if (typeof data[key] === "string" && data[key].trim()) result[key] = data[key].trim().slice(0, limit);
    }
    return Object.keys(result).length > 1 ? result : undefined;
  } catch { return undefined; }
}

export function trackMeta(event: string, data: Record<string, unknown>, options?: Record<string, unknown>) {
  try {
    const fbq = (window as any).fbq;
    if (typeof fbq === "function") fbq("track", event, data, ...(options ? [options] : []));
  } catch { /* Tracking must not interrupt browsing or checkout. */ }
}

export function trackPurchase(order: { id?: string | null; orderId?: string | null; total?: number | null }) {
  const id = order.orderId || order.id;
  const value = Number(order.total);
  if (!id || order.total == null || !Number.isFinite(value) || value < 0) return;
  const key = `fsx_purchase_${id}`;
  try {
    if (localStorage.getItem(key)) return;
    if (typeof (window as any).fbq !== "function") return;
    trackMeta("Purchase", { value, currency: "INR", content_type: "product" }, { eventID: String(id) });
    localStorage.setItem(key, "1");
  } catch { /* Tracking must never interrupt an order. */ }
}
