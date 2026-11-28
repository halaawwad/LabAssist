import { verifiedPrice } from "./purchase-evidence";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  HttpException,
} from "@nestjs/common";
import { Actor } from "../common/security/identity";
import { ProjectFinanceService } from "./project-finance.service";
import { PurchaseAIProvider } from "./purchase-ai.provider";
const money = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
function singlePurchaseDraft(
  raw: any,
  transcript: string,
  budgetCurrency: string,
  today: string,
  bom: { id: string; name: string }[],
) {
  if (
    !raw ||
    typeof raw !== "object" ||
    !["unit", "total", "unknown"].includes(raw.basis) ||
    !Number.isInteger(raw.itemCount)
  )
    throw new ServiceUnavailableException("Invalid purchase analysis. Please edit the text.");
  const questions: string[] = [];
  const label = typeof raw.name === "string" ? raw.name.trim().slice(0, 240) : "";
  if (!label || raw.itemCount !== 1)
    questions.push("Describe one purchased item at a time. / اذكر قطعة واحدة بكل عملية.");
  const quantity =
    Number.isInteger(raw.quantity) && raw.quantity > 0 && raw.quantity <= 1000000
      ? raw.quantity
      : null;
  if (quantity === null) questions.push("Specify the quantity. / حدّد الكمية.");
  const amount = typeof raw.amount === "string" && money.test(raw.amount) ? raw.amount : null;
  let unitPrice: string | null = null;
  if (amount !== null && raw.basis === "unit") unitPrice = amount;
  if (amount !== null && raw.basis === "total" && quantity) {
    const parts = amount.split(".");
    const cents = BigInt(parts[0]) * 100n + BigInt((parts[1] || "").padEnd(2, "0"));
    if (cents % BigInt(quantity) === 0n) {
      const each = cents / BigInt(quantity);
      unitPrice = String(each / 100n) + "." + String(each % 100n).padStart(2, "0");
    } else
      questions.push(
        "Total cannot be split into exact two-decimal unit prices. Enter the price manually. / حدّد سعر الوحدة يدويًا.",
      );
  }
  if (unitPrice === null)
    questions.push(
      "Specify the unit price, or explicitly state the total price. / حدّد سعر الوحدة أو وضّح أن السعر إجمالي.",
    );
  const currency = typeof raw.currency === "string" ? raw.currency.toUpperCase() : null;
  if (currency !== budgetCurrency)
    questions.push(
      currency
        ? "Spoken currency differs from the project budget; do not convert automatically. / العملة مختلفة عن ميزانية المشروع."
        : "Confirm the project currency: " + budgetCurrency + " / أكّد عملة المشروع.",
    );
  let purchasedOn = today;
  if (raw.date !== null && raw.date !== undefined) {
    if (
      typeof raw.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.date) &&
      !Number.isNaN(Date.parse(raw.date)) &&
      new Date(raw.date).toISOString().slice(0, 10) === raw.date &&
      raw.date <= today
    )
      purchasedOn = raw.date;
    else questions.push("Check the purchase date. / راجع تاريخ الشراء.");
  }
  const normalized = (s: string) =>
    s.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
  const matches = bom.filter((p) => normalized(p.name) === normalized(label));
  let total: string | null = null;
  if (unitPrice !== null && quantity) {
    const parts = unitPrice.split(".");
    const cents =
      (BigInt(parts[0]) * 100n + BigInt((parts[1] || "").padEnd(2, "0"))) * BigInt(quantity);
    total = String(cents / 100n) + "." + String(cents % 100n).padStart(2, "0");
  }
  return {
    total,
    canApply: raw.itemCount === 1 && !!label && (!currency || currency === budgetCurrency),
    transcript,
    label,
    quantity,
    unitPrice,
    currency,
    sellerName: typeof raw.seller === "string" ? raw.seller.slice(0, 240) : "",
    purchasedOn,
    bomItemId: matches.length === 1 ? matches[0].id : "",
    questions,
  };
}
export function purchaseDraft(
  raw: any,
  transcript: string,
  budgetCurrency: string,
  today: string,
  bom: { id: string; name: string }[],
) {
  const sources = Array.isArray(raw?.items) ? raw.items : null;
  if (sources && (!sources.length || sources.length > 10))
    throw new BadRequestException("Describe between one and ten purchased items.");
  const drafts = sources
    ? sources.map((item: any) =>
        singlePurchaseDraft(
          { ...verifiedPrice(item, transcript), itemCount: 1, seller: raw.seller, date: raw.date },
          transcript,
          budgetCurrency,
          today,
          bom,
        ),
      )
    : [singlePurchaseDraft(raw, transcript, budgetCurrency, today, bom)];
  const first = drafts[0];
  let total: string | null = null;
  if (
    drafts.every((d: any) => d.total !== null && (!d.currency || d.currency === budgetCurrency))
  ) {
    const cents = drafts.reduce((sum: bigint, d: any) => {
      const p = d.total.split(".");
      return sum + BigInt(p[0]) * 100n + BigInt(p[1] || "0");
    }, 0n);
    total = String(cents / 100n) + "." + String(cents % 100n).padStart(2, "0");
  }
  return {
    ...first,
    total,
    label: drafts.map((d: any) => d.label).join("، "),
    quantity: drafts.length === 1 ? first.quantity : null,
    unitPrice: drafts.length === 1 ? first.unitPrice : null,
    canApply: drafts.every((d: any) => d.canApply),
    questions: drafts.flatMap((d: any) =>
      d.questions.map((q: string) => (drafts.length > 1 ? d.label + ": " + q : q)),
    ),
    lines: drafts.map((d: any) => ({
      label: d.label,
      quantity: d.quantity,
      unitPrice: d.unitPrice,
      currency: d.currency,
      bomItemId: d.bomItemId,
    })),
  };
}
@Injectable()
export class PurchaseAIService {
  private usage = new Map<string, { day: string; count: number; busy: boolean }>();
  constructor(
    private finance: ProjectFinanceService,
    private provider: PurchaseAIProvider,
  ) {}
  private async context(actor: Actor, id: string) {
    const data = await this.finance.read(actor, id);
    if (data.readOnly) throw new ForbiddenException("Project is read-only.");
    if (!data.budget) throw new BadRequestException("Set your project budget first.");
    return data;
  }
  private async limited<T>(actor: Actor, run: () => Promise<T>) {
    const day = new Date().toISOString().slice(0, 10);
    for (const [key, value] of this.usage) if (value.day !== day) this.usage.delete(key);
    const entry = this.usage.get(actor.id) || { day, count: 0, busy: false };
    if (entry.busy || entry.count >= 30)
      throw new HttpException("AI usage limit reached. Please try later or enter manually.", 429);
    entry.busy = true;
    entry.count++;
    this.usage.set(actor.id, entry);
    try {
      return await run();
    } finally {
      entry.busy = false;
    }
  }
  async preview(actor: Actor, id: string, text: string) {
    const data = await this.context(actor, id);
    return this.limited(actor, async () => {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Hebron" });
      return purchaseDraft(
        await this.provider.extract(text, today),
        text,
        data.budget!.currency,
        today,
        data.bom.filter((p) => p.isNeeded),
      );
    });
  }
  async transcribe(
    actor: Actor,
    id: string,
    content: string,
    format: string,
    language: "ar" | "en" = "ar",
  ) {
    await this.context(actor, id);
    const bytes = Buffer.from(content, "base64");
    if (!bytes.length || bytes.length > 4194304 || bytes.toString("base64") !== content)
      throw new BadRequestException("Record up to 60 seconds (max 4 MiB).");
    return this.limited(actor, async () => ({
      transcript: await this.provider.transcribe(content, format, language),
    }));
  }
}
