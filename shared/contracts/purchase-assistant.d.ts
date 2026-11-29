export type PurchaseDraftLine = {
  label: string;
  quantity: number | null;
  unitPrice: string | null;
  currency: string | null;
  bomItemId: string;
};
export type PurchaseDraft = {
  lines?: PurchaseDraftLine[];
  total: string | null;
  transcript: string;
  label: string;
  quantity: number | null;
  unitPrice: string | null;
  currency: string | null;
  sellerName: string;
  purchasedOn: string;
  bomItemId: string;
  canApply: boolean;
  questions: string[];
};
