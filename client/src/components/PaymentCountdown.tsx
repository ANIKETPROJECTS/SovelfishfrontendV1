import { useEffect, useState } from "react";

export function PaymentCountdown({ expiresAt }: { expiresAt?: string | Date | null }) {
  const [now, setNow] = useState(() => Date.now());
  const deadline = expiresAt ? new Date(expiresAt).getTime() : Number.NaN;

  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  if (!Number.isFinite(deadline)) return null;
  const remainingMs = Math.max(0, deadline - now);
  const minutes = Math.floor(remainingMs / 60_000);
  const seconds = Math.floor((remainingMs % 60_000) / 1_000);
  const label = remainingMs === 0
    ? "Checking payment status"
    : `${minutes}:${String(seconds).padStart(2, "0")} remaining`;

  return (
    <span className="font-semibold tabular-nums" aria-live="off" data-testid="payment-countdown">
      {label}
    </span>
  );
}
