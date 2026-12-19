import { useOrders, useUpdateOrderStatus } from "@/hooks/use-orders";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { format } from "date-fns";
import { useState } from "react";
import { getOrderItemsSubtotal } from "@shared/orderItems";

function getIndiaDateKey(value: unknown): string | null {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
      ? value
      : null;
  }
  if (!(typeof value === "string" || value instanceof Date)) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parsed);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  return year && month && day ? `${year}-${month}-${day}` : null;
}

function getScheduledDeliveryDateLabel(order: {
  deliveryDate?: string | null;
  orderType?: string | null;
  nextDayOrder?: boolean;
  createdAt?: Date | string | null;
}) {
  const deliveryDate = getIndiaDateKey(order.deliveryDate);
  if (!deliveryDate) return null;

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${deliveryDate}T12:00:00+05:30`));
}

const STATUSES = [
  { value: "pending", label: "Pending", color: "border-amber-200 bg-amber-50 text-amber-700" },
  { value: "confirmed", label: "Confirmed", color: "border-blue-200 bg-blue-50 text-blue-700" },
  { value: "out_for_delivery", label: "Out for Delivery", color: "border-purple-200 bg-purple-50 text-purple-700" },
  { value: "delivered", label: "Delivered", color: "border-emerald-200 bg-emerald-50 text-emerald-700" }
];

export default function Orders() {
  const { data: orders } = useOrders();
  const { mutate: updateStatus } = useUpdateOrderStatus();
  const [sourceFilter, setSourceFilter] = useState("all");

  // Sort: pending first, then confirmed, etc. newest first within status.
  const sortedOrders = [...(orders || [])].filter((order) => {
    if (sourceFilter === "all") return true;
    if (order.orderId && !order.orderId.startsWith("FTW")) return false;
    const source = (order.utm_source ?? "").trim().toLowerCase();
    return sourceFilter === "direct" ? !source : sourceFilter === "meta" ? source === "meta" : !!source && source !== "meta";
  }).sort((a, b) => {
    if (a.status === b.status) {
      return new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime();
    }
    const order = { "pending": 1, "confirmed": 2, "out_for_delivery": 3, "delivered": 4 };
    return (order[a.status as keyof typeof order] || 9) - (order[b.status as keyof typeof order] || 9);
  });

  return (
    <div className="space-y-6 animate-in fade-in">
      <h1 className="text-3xl font-display font-bold">Orders</h1>
      <div className="w-48">
        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger aria-label="Filter orders by source"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            <SelectItem value="meta">Meta</SelectItem>
            <SelectItem value="direct">Direct</SelectItem>
            <SelectItem value="other">Other</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card className="rounded-2xl shadow-sm border overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Delivery Area</TableHead>
              <TableHead>Voice note</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Total</TableHead>
              <TableHead className="text-right">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedOrders.map((order) => {
              const items = order.items as any[];
              const total = Number(order.total ?? getOrderItemsSubtotal(items));
              const statusConfig = STATUSES.find(s => s.value === order.status) || STATUSES[0];
              const inventoryReviewRequired = Boolean((order as any).inventoryReviewRequired);
              const paymentStatus = String(order.paymentStatus ?? "");
              const paymentPending = paymentStatus === "pending";
              const paymentFailed = paymentStatus === "failed";
              const paymentCompleted = paymentStatus === "completed" || paymentStatus === "paid";
              const cityArea = order.cityArea ?? order.deliveryArea;
              const deliveryDateLabel = getScheduledDeliveryDateLabel(order);
              const createdAt = order.createdAt ? new Date(order.createdAt) : null;
              const placedDateLabel = createdAt && !Number.isNaN(createdAt.getTime())
                ? format(createdAt, "MMM d, h:mm a")
                : "Date unavailable";

              return (
                <TableRow key={order.id} className="group">
                  <TableCell className="whitespace-nowrap">
                    <div>Placed: {placedDateLabel}</div>
                    {deliveryDateLabel && (
                      <div className="mt-1 text-xs font-semibold text-[#7B3A14]">
                        Delivery: {deliveryDateLabel}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{order.customerName}</div>
                    <div className="text-xs text-muted-foreground">{order.phone}</div>
                    {order.orderId && <div className="text-xs font-mono text-primary mt-0.5">{order.orderId}</div>}
                    {paymentPending && (
                      <div className="text-xs font-medium text-amber-700 mt-1">Awaiting UPI payment</div>
                    )}
                    {paymentFailed && (
                      <div className="text-xs font-medium text-red-700 mt-1">Payment failed</div>
                    )}
                    {paymentCompleted && (
                      <div className="text-xs font-medium text-emerald-700 mt-1">Paid online</div>
                    )}
                    {inventoryReviewRequired && (
                      <div className="text-xs font-medium text-amber-700 mt-1">
                        Inventory review required
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {order.orderId && !order.orderId.startsWith("FTW") ? "—" : order.utm_source || "Direct"}
                    {order.utm_campaign && <div className="text-xs text-muted-foreground">{order.utm_campaign}</div>}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{cityArea}</div>
                    {Number(order.deliveryCharge ?? 0) > 0 ? (
                      <div className="text-xs text-muted-foreground mt-0.5">
                        ₹{order.deliveryCharge} delivery fee
                      </div>
                    ) : Number(order.cityAreaCharge ?? 0) > 0 ? (
                      <div className="text-xs text-muted-foreground mt-0.5">
                        ₹{order.cityAreaCharge} area charge per item included
                      </div>
                    ) : null}
                    {order.notes && <div className="text-xs text-muted-foreground mt-0.5 truncate max-w-[150px]">Note: {order.notes}</div>}
                  </TableCell>
                  <TableCell>
                    {order.voiceNoteId ? (
                      <audio
                        controls
                        preload="none"
                        src={`/api/order-voice-notes/${encodeURIComponent(order.voiceNoteId)}`}
                        className="h-9 w-48 max-w-full"
                        aria-label={`Voice note for order ${order.orderId ?? order.id}`}
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="text-sm max-w-[200px]">
                      {items.map((item, index) => {
                        const unitPrice = Number(item.price ?? 0);
                        const basePrice = item.basePrice == null ? null : Number(item.basePrice);
                        const itemAreaCharge = Number(item.cityAreaCharge ?? order.cityAreaCharge ?? 0);
                        return (
                          <div key={`${item.productId ?? item.name}-${index}`} className="mb-1 last:mb-0">
                            <div>{item.quantity}× {item.name} · ₹{unitPrice} each</div>
                            {item.offerWeightOption && (
                              <div className="text-xs text-muted-foreground">
                                Bulk weight: {item.offerWeightOption.weight} ·{" "}
                                {item.offerIsFree ? "Free" : `₹${item.offerWeightOption.price}`}
                                {(item.offerWeightOption.pieces || item.offerWeightOption.serves) && (
                                  <span>
                                    {" · "}
                                    {item.offerWeightOption.pieces && `Pieces: ${item.offerWeightOption.pieces}`}
                                    {item.offerWeightOption.pieces && item.offerWeightOption.serves ? " · " : ""}
                                    {item.offerWeightOption.serves && `Serves: ${item.offerWeightOption.serves}`}
                                  </span>
                                )}
                              </div>
                            )}
                            {item.offerCuttingOption && (
                              <div className="text-xs font-medium text-[#7B3A14]">
                                Offer cutting: {item.offerCuttingOption.name}
                                {item.offerCuttingOption.price > 0
                                  ? ` (+₹${item.offerCuttingOption.price})`
                                  : ""}
                              </div>
                            )}
                            {(item.pieces || item.serves) &&
                              !(item.offerWeightOption?.pieces || item.offerWeightOption?.serves) && (
                              <div className="text-xs text-muted-foreground">
                                {item.pieces && `Pieces: ${item.pieces}`}
                                {item.pieces && item.serves ? " · " : ""}
                                {item.serves && `Serves: ${item.serves}`}
                              </div>
                            )}
                            {item.batchNumber && (
                              <div className="text-xs text-muted-foreground">
                                Batch: {item.batchNumber}
                              </div>
                            )}
                            {Array.isArray(item.cuttingMethods) && item.cuttingMethods.length > 0 && (
                              <div className="text-xs font-medium text-[#7B3A14]">
                                Cutting: {item.cuttingMethods.join(", ")}
                              </div>
                            )}
                            {Array.isArray(item.comboIncludes) && item.comboIncludes.map((include: any, includeIndex: number) => (
                              <div
                                key={`${include.productId ?? include.label ?? "combo-item"}-${includeIndex}`}
                                className="ml-2 border-l border-border pl-2 text-xs"
                              >
                                <div className="text-muted-foreground">
                                  {include.quantity ?? 1}× {include.label ?? "Combo item"}
                                </div>
                                {Array.isArray(include.cuttingMethods) && include.cuttingMethods.length > 0 && (
                                  <div className="font-medium text-[#7B3A14]">
                                    Cutting: {include.cuttingMethods.join(", ")}
                                  </div>
                                )}
                              </div>
                            ))}
                            {Array.isArray(item.addOns) && item.addOns.map((addOn: any, addOnIndex: number) => (
                              <div
                                key={`${addOn.addOnProductId ?? addOn.name ?? "add-on"}-${addOnIndex}`}
                                className="ml-2 border-l border-[#ead9c8] pl-2 text-xs"
                              >
                                <div className="font-medium text-[#7B3A14]">
                                  {addOn.quantity ?? 1}× Add-on: {addOn.name ?? "Curry mix"}
                                  {addOn.price != null ? ` · ₹${addOn.price} each` : ""}
                                </div>
                              </div>
                            ))}
                            {itemAreaCharge > 0 && basePrice != null && (
                              <div className="text-xs text-muted-foreground">
                                Base ₹{basePrice} + ₹{itemAreaCharge} area
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </TableCell>
                  <TableCell className="font-bold">₹{total}</TableCell>
                  <TableCell className="text-right">
                    <Select 
                      defaultValue={order.status} 
                      disabled={paymentPending || paymentFailed}
                      onValueChange={(val) => updateStatus({ id: order.id, status: val })}
                    >
                      <SelectTrigger className={`w-[140px] h-8 text-xs ml-auto ${statusConfig.color}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUSES.map(s => (
                          <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              );
            })}
            {sortedOrders.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                  No orders yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
