import { useRef, useState } from "react";
import { newExpenseKey, validMoney, type FinanceClient } from "./useProjectFinance";
import type { PurchaseDraft } from "../contracts/purchase-assistant";
export function useReviewedPurchaseSave(finance: FinanceClient) {
  const keys = useRef(new WeakMap<PurchaseDraft, { key: string; saved: boolean }>()),
    busy = useRef(false);
  const [saved, setSaved] = useState(false);
  async function save(draft: PurchaseDraft) {
    const lines = draft.lines?.length ? draft.lines : [draft];
    if (
      busy.current ||
      !draft.canApply ||
      !finance.data?.budget ||
      lines.some(
        (l) =>
          !l.label.trim() ||
          l.quantity === null ||
          !Number.isInteger(l.quantity) ||
          l.quantity < 1 ||
          l.unitPrice === null ||
          !validMoney(l.unitPrice) ||
          (l.currency && l.currency !== finance.data!.budget!.currency),
      )
    )
      return false;
    let entry = keys.current.get(draft);
    if (!entry) {
      entry = { key: newExpenseKey(), saved: false };
      keys.current.set(draft, entry);
    }
    if (entry.saved) return true;
    busy.current = true;
    setSaved(false);
    try {
      const result = await finance.save("expenses", "POST", {
        requestKey: entry.key,
        purchasedOn: draft.purchasedOn,
        sellerName: draft.sellerName,
        lines: lines.map((l) => ({
          ...(l.bomItemId ? { bomItemId: l.bomItemId } : {}),
          label: l.label.trim(),
          quantity: l.quantity,
          unitPrice: l.unitPrice,
        })),
      });
      if (result) {
        entry.saved = true;
        setSaved(true);
      }
      return result;
    } finally {
      busy.current = false;
    }
  }
  return { save, saved };
}
