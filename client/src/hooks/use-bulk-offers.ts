import { useQuery } from "@tanstack/react-query";
import type { BulkOffer } from "@shared/schema";
import { getHubHeaders } from "@/lib/queryClient";

export function useBulkOffers(enabled = true) {
  return useQuery<BulkOffer[]>({
    queryKey: ["/api/bulk-offers"],
    enabled,
    queryFn: async () => {
      const response = await fetch("/api/bulk-offers", {
        headers: getHubHeaders(),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to fetch bulk offers");
      return response.json() as Promise<BulkOffer[]>;
    },
  });
}
