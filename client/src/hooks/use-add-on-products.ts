export type AddOnProduct = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  weight: string | null;
  unit?: string | null;
  imageUrl: string | null;
  compatibleCategories: string[];
  standalonePurchaseAllowed: false;
};

export type AddOnProductsResponse = {
  subHubId: string;
  addOnProducts: AddOnProduct[];
};

