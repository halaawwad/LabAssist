import { ComponentPreview } from "./ComponentPreview";
import type { PartDef } from "@/lib/lab/catalog";
import type { ReactNode } from "react";
import { Box, Cpu, Info, Minus, Plus, Trash2 } from "lucide-react";
import {
  formatPriceRange,
  type PriceEstimate,
  type SelectedPrice,
} from "@/lib/market/projectPrices";

type CardPart = { name: string; identity?: string; quantity: number; role: string; reason: string };
export function ComponentSuggestionCard({
  part,
  catalog,
  image,
  definition,
  category,
  price,
  estimate,
  priceLoading,
  priceIncomplete,
  arabic,
  open,
  onToggle,
  onDetails,
  onLab,
  onQuantity,
  onRemove,
  missingAction,
}: {
  part: CardPart;
  catalog: boolean;
  image?: string | undefined;
  definition?: PartDef | undefined;
  category?: string | undefined;
  price?: SelectedPrice | null | undefined;
  estimate?: PriceEstimate | undefined;
  priceLoading: boolean;
  priceIncomplete?: boolean | undefined;
  arabic: boolean;
  open: boolean;
  onToggle: () => void;
  onDetails: () => void;
  onLab?: (() => void) | undefined;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
  missingAction?: ReactNode;
}) {
  const t = (en: string, ar: string) => (arabic ? ar : en);
  const date = (value: string | null) =>
    value && !Number.isNaN(Date.parse(value))
      ? new Date(value).toLocaleDateString(arabic ? "ar" : "en-GB")
      : t(
          "date unknown",
          "\u0627\u0644\u062a\u0627\u0631\u064a\u062e \u063a\u064a\u0631 \u0645\u0639\u0631\u0648\u0641",
        );
  const total = price
    ? `${(price.amount * part.quantity).toFixed(2)} ${price.currency}`
    : estimate
      ? formatPriceRange(estimate.low * part.quantity, estimate.high * part.quantity)
      : "--";
  return (
    <article className="min-w-0 rounded-2xl border border-[#dce1cd] bg-[#faf9ef]/80 p-3 text-[#34432b]">
      <div className="flex items-start gap-3">
        {(catalog || definition) && (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#e9eddd]">
            {definition ? (
              <div className="h-full w-full [&_.component-preview]:h-full [&_.component-preview]:w-full [&_.component-preview-controls]:hidden [&_.component-preview-hint]:hidden">
                <ComponentPreview model={definition.id} definition={definition} />
              </div>
            ) : image ? (
              <img src={image} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
            ) : (
              <Cpu size={28} className="text-[#73805d]" />
            )}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-bold">{part.name}</h4>
          {definition && (
            <p className="text-xs">
              {t(
                "Approximate model; pinout unverified",
                "\u0646\u0645\u0648\u0630\u062c \u062a\u0642\u0631\u064a\u0628\u064a \u0648\u0623\u0637\u0631\u0627\u0641 \u063a\u064a\u0631 \u0645\u0624\u0643\u062f\u0629",
              )}
            </p>
          )}
          {price ? (
            <>
              <p className="font-semibold">
                {price.amount.toFixed(2)} {price.currency} / unit
              </p>
              <p className="text-xs text-[#68725c]">
                {price.url ? (
                  <a
                    href={price.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    {price.source}
                  </a>
                ) : (
                  price.source
                )}{" "}
                · {t("Reference price", "\u0633\u0639\u0631 \u0645\u0631\u062c\u0639\u064a")} ·{" "}
                {t("Last checked", "\u0622\u062e\u0631 \u062a\u062d\u0642\u0642")}:{" "}
                {date(price.checkedAt)}
                {price.stale
                  ? ` - ${t("Stale price", "\u0633\u0639\u0631 \u0642\u062f\u064a\u0645")}`
                  : ""}
              </p>
            </>
          ) : estimate ? (
            <>
              <p className="font-semibold text-[#815d36]">
                {formatPriceRange(estimate.low, estimate.high)} / unit
              </p>
              <p className="text-xs text-[#815d36]">
                {t(
                  "Estimated Global Price · AI estimate · unverified",
                  "\u0627\u0644\u0633\u0639\u0631 \u0627\u0644\u0639\u0627\u0644\u0645\u064a \u062a\u0642\u062f\u064a\u0631\u064a \u0648\u063a\u064a\u0631 \u0645\u0624\u0643\u062f",
                )}{" "}
                · {date(estimate.estimatedAt)}
              </p>
            </>
          ) : (
            <p className="text-xs text-[#68725c]">
              {priceLoading
                ? t(
                    "Resolving price…",
                    "\u062c\u0627\u0631\u064d \u062a\u062d\u062f\u064a\u062f \u0627\u0644\u0633\u0639\u0631",
                  )
                : t(
                    "Price unavailable",
                    "\u0627\u0644\u0633\u0639\u0631 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d",
                  )}
            </p>
          )}
          {priceIncomplete && (
            <p className="text-xs text-[#815d36]">
              {t(
                "Some price sources could not be checked",
                "\u062a\u0639\u0630\u0631 \u0627\u0644\u062a\u062d\u0642\u0642 \u0645\u0646 \u0628\u0639\u0636 \u0627\u0644\u0645\u0635\u0627\u062f\u0631",
              )}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${t("Show component details", "\u0639\u0631\u0636 \u0627\u0644\u062a\u0641\u0627\u0635\u064a\u0644")} ${part.name}`}
          onClick={onToggle}
          className="rounded-full p-2 text-[#45573b]"
        >
          <Info size={17} />
        </button>
      </div>
      {open && (
        <div
          className="mt-3 space-y-1 rounded-xl bg-[#e9eddd]/70 p-3 text-xs"
          role="region"
          aria-label={`${part.name} details`}
        >
          <p>
            <strong>{t("Category", "\u0627\u0644\u0641\u0626\u0629")}:</strong>{" "}
            {category || t("Unknown", "\u063a\u064a\u0631 \u0645\u0639\u0631\u0648\u0641")}
          </p>
          <p>
            <strong>{t("Role", "\u0627\u0644\u062f\u0648\u0631")}:</strong> {part.role || "—"}
          </p>
          <p>
            <strong>{t("Why", "\u0627\u0644\u0633\u0628\u0628")}:</strong> {part.reason || "—"}
          </p>
          <p>
            <strong>
              {t(
                "Exact variant",
                "\u0627\u0644\u0646\u0633\u062e\u0629 \u0627\u0644\u0645\u0637\u0627\u0628\u0642\u0629",
              )}
              :
            </strong>{" "}
            {price
              ? [
                  price.variant.manufacturer,
                  price.variant.modelNumber,
                  price.variant.packageOrRevision,
                ]
                  .filter(Boolean)
                  .join(" / ") || "—"
              : t("Unknown", "\u063a\u064a\u0631 \u0645\u0639\u0631\u0648\u0641")}
          </p>
          {part.identity && (
            <p>
              <strong>{t("Lookup identity", "هوية البحث")}:</strong> {part.identity}
            </p>
          )}
          <div className="flex flex-wrap gap-3 pt-1">
            {catalog && (
              <button type="button" className="font-semibold underline" onClick={onDetails}>
                {t(
                  "View in Catalog",
                  "\u0639\u0631\u0636 \u0641\u064a \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c",
                )}
              </button>
            )}
            {onLab && (
              <button
                type="button"
                className="inline-flex items-center gap-1 font-semibold underline"
                onClick={onLab}
              >
                <Box size={14} />
                {t(
                  "View in 3D",
                  "\u0639\u0631\u0636 \u062b\u0644\u0627\u062b\u064a \u0627\u0644\u0623\u0628\u0639\u0627\u062f",
                )}
              </button>
            )}
          </div>
        </div>
      )}
      {missingAction && <div className="mt-2">{missingAction}</div>}
      <div className="mt-2 flex items-center gap-2 border-t border-[#e1e4d5] pt-2">
        <button
          type="button"
          aria-label={`Decrease ${part.name}`}
          disabled={part.quantity <= 1}
          onClick={() => onQuantity(part.quantity - 1)}
          className="rounded p-2"
        >
          <Minus size={15} />
        </button>
        <input
          aria-label={`Quantity ${part.name}`}
          type="number"
          min={1}
          max={50}
          value={part.quantity}
          onChange={(e) => onQuantity(Number(e.target.value))}
          className="w-12 rounded border border-[#d6dccb] bg-transparent p-1 text-center"
        />
        <button
          type="button"
          aria-label={`Increase ${part.name}`}
          disabled={part.quantity >= 50}
          onClick={() => onQuantity(part.quantity + 1)}
          className="rounded p-2"
        >
          <Plus size={15} />
        </button>
        <strong className="text-xs">{total}</strong>
        <button
          type="button"
          aria-label={`Remove ${part.name}`}
          onClick={onRemove}
          className="ms-auto rounded p-2 text-[#8d5b47]"
        >
          <Trash2 size={17} />
        </button>
      </div>
    </article>
  );
}
