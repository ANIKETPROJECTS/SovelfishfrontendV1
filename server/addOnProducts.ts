export const ADD_ON_API_ORIGINS = {
  development:
    "https://b127f11e-98e8-47f6-92f4-b10694eab256-00-2zmffkryabve2.pike.replit.dev",
  production: "https://admin.freshstockxchange.com",
} as const;

export class AddOnApiError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = "AddOnApiError";
    this.statusCode = statusCode;
  }
}

export type AddOnSelection = {
  addOnProductId: string;
  quantity: number;
};

export type AddOnCheckoutItem = {
  productId: string;
  name: string;
  quantity: number;
  addOns?: Array<AddOnSelection & Record<string, unknown>>;
  [key: string]: unknown;
};

export function getAddOnApiOrigin(nodeEnv = process.env.NODE_ENV): string {
  return nodeEnv === "production"
    ? ADD_ON_API_ORIGINS.production
    : ADD_ON_API_ORIGINS.development;
}

function getApiUrl(subHubId: string, validate = false): URL {
  const origin = getAddOnApiOrigin();
  const action = validate ? "/validate" : "";
  return new URL(
    `/api/public/sub-hubs/${encodeURIComponent(subHubId)}/add-on-products${action}`,
    origin,
  );
}

async function requestApi(url: URL, init?: RequestInit): Promise<any> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AddOnApiError("The add-on service could not be reached. Please try again.");
  }

  if (
    response.status === 307 &&
    process.env.NODE_ENV !== "production" &&
    url.origin === ADD_ON_API_ORIGINS.development
  ) {
    const productionUrl = new URL(
      `${url.pathname}${url.search}`,
      ADD_ON_API_ORIGINS.production,
    );
    return requestApi(productionUrl, init);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AddOnApiError(
        "The add-on service rejected the request. Please try again later.",
        502,
      );
    }
    throw new AddOnApiError(
      `The add-on service is temporarily unavailable (HTTP ${response.status}).`,
      502,
    );
  }

  try {
    return await response.json();
  } catch {
    throw new AddOnApiError("The add-on service returned an invalid response.");
  }
}

export async function getAddOnProducts(
  subHubId: string,
  mainProductIds: string[],
): Promise<any[]> {
  const url = getApiUrl(subHubId);
  url.searchParams.set("mainProductIds", [...new Set(mainProductIds)].join(","));
  const data = await requestApi(url);
  if (!Array.isArray(data?.addOnProducts)) {
    throw new AddOnApiError("The add-on service returned an invalid product list.");
  }
  return data.addOnProducts;
}

function canonicalAddOn(
  raw: any,
  requestedSelection: AddOnSelection,
): Record<string, unknown> {
  const addOnProductId = String(
    raw?.addOnProductId ?? raw?.productId ?? raw?.id ?? raw?._id ?? "",
  ).trim();
  const name = typeof raw?.name === "string" ? raw.name.trim() : "";
  const price = Number(raw?.price);
  const quantity = Number(raw?.quantity ?? requestedSelection.quantity);
  if (
    addOnProductId !== requestedSelection.addOnProductId ||
    !name ||
    !Number.isFinite(price) ||
    price < 0 ||
    !Number.isInteger(quantity) ||
    quantity !== requestedSelection.quantity
  ) {
    throw new AddOnApiError("The add-on service returned incomplete checkout details.");
  }

  return {
    addOnProductId,
    isAddOn: true,
    name,
    price,
    quantity,
    ...(typeof raw?.unit === "string"
      ? { unit: raw.unit }
      : typeof raw?.weight === "string"
        ? { unit: raw.weight }
        : {}),
    ...(typeof raw?.weight === "string" ? { weight: raw.weight } : {}),
    ...(typeof raw?.description === "string" ? { description: raw.description } : {}),
    ...(typeof raw?.imageUrl === "string" ? { imageUrl: raw.imageUrl } : {}),
  };
}

export async function validateAddOnSelections<T extends AddOnCheckoutItem>(
  subHubId: string,
  items: T[],
): Promise<T[]> {
  const selectedEntries = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => (item.addOns?.length ?? 0) > 0);
  if (selectedEntries.length === 0) return items;

  const response = await requestApi(getApiUrl(subHubId, true), {
    method: "POST",
    body: JSON.stringify({
      items: items.map((item) => ({
        productId: item.productId,
        name: item.name,
        price: 0,
        quantity: item.quantity,
        addOns: (item.addOns ?? []).map(({ addOnProductId, quantity }) => ({
          addOnProductId,
          quantity,
        })),
      })),
    }),
  });
  const returnedItems = Array.isArray(response?.items)
    ? response.items
    : Array.isArray(response?.validatedItems)
      ? response.validatedItems
      : null;
  if (!returnedItems) {
    throw new AddOnApiError("The add-on service returned invalid checkout details.");
  }

  const returnedForSelected = new Map<number, any>();
  if (returnedItems.length === items.length) {
    returnedItems.forEach((returned, index) => {
      const returnedParentId = String(
        returned?.productId ?? returned?.mainProductId ?? "",
      ).trim();
      if (returnedParentId && returnedParentId !== items[index].productId) {
        throw new AddOnApiError("The add-on service returned mismatched cart items.");
      }
      returnedForSelected.set(index, returned);
    });
  } else if (returnedItems.length === selectedEntries.length) {
    selectedEntries.forEach(({ item, index }, returnedIndex) => {
      const returned = returnedItems[returnedIndex];
      const returnedParentId = String(
        returned?.productId ?? returned?.mainProductId ?? "",
      ).trim();
      if (returnedParentId && returnedParentId !== item.productId) {
        throw new AddOnApiError("The add-on service returned mismatched cart items.");
      }
      returnedForSelected.set(index, returned);
    });
  } else {
    throw new AddOnApiError("The add-on service did not validate the selected items.");
  }

  return items.map((item, index) => {
    if (!(item.addOns?.length ?? 0)) return item;
    const returned = returnedForSelected.get(index);
    if (!returned) {
      throw new AddOnApiError("The add-on service did not validate the selected items.");
    }
    const returnedAddOns = Array.isArray(returned?.addOns)
      ? returned.addOns
      : Array.isArray(returned?.items)
        ? returned.items
        : null;
    if (!returnedAddOns) {
      throw new AddOnApiError("The add-on service did not validate the selected items.");
    }

    const canonical = (item.addOns ?? []).map((selection) => {
      const returnedAddOn = returnedAddOns.find((candidate: any) =>
        String(
          candidate?.addOnProductId ?? candidate?.productId ?? candidate?.id ?? "",
        ).trim() === selection.addOnProductId,
      );
      if (!returnedAddOn) {
        throw new AddOnApiError("A selected add-on is no longer available.");
      }
      return canonicalAddOn(returnedAddOn, selection);
    });
    return { ...item, addOns: canonical } as T;
  });
}
