export type PurchaseDraft = {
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
