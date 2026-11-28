import { useEffect, useRef, useState } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Box, Cpu, Info, Package, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatPriceRange,
  type PriceEstimate,
  type SelectedPrice,
} from "@/lib/market/projectPrices";

type CardPart = { name: string; quantity: number; role: string; reason: string };
export function ComponentSuggestionCard({
  part,
  catalog,
  image,
  category,
  price,
  estimate,
  priceLoading,
  priceIncomplete,
  arabic,
  onDetails,
  onLab,
  onQuantity,
  onRemove,
}: {
  part: CardPart;
  catalog: boolean;
  image?: string | undefined;
  category?: string | undefined;
  price?: SelectedPrice | null | undefined;
  estimate?: PriceEstimate | undefined;
  priceLoading: boolean;
  priceIncomplete?: boolean | undefined;
  arabic: boolean;
  onDetails: () => void;
  onLab?: (() => void) | undefined;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusPanel = useRef(false);
  const cancelClose = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const scheduleClose = () => {
    cancelClose();
    timer.current = setTimeout(() => {
      if (
        !card.current?.contains(document.activeElement) &&
        !panel.current?.contains(document.activeElement)
      )
        setOpen(false);
    }, 350);
  };
  const show = (focus = false) => {
    cancelClose();
    focusPanel.current = focus;
    setOpen(true);
    if (focus && open) requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
  };
  useEffect(() => () => cancelClose(), []);
  const t = (en: string, ar: string) => (arabic ? ar : en);
  const date = (value: string | null) =>
    value && !Number.isNaN(Date.parse(value))
      ? new Date(value).toLocaleDateString(arabic ? "ar" : "en-GB")
      : t("date unknown", "التاريخ غير معروف");
  const content = (
    <div
      className="rounded-xl border border-[#d5dcc7] bg-[#fffef6] p-4 text-xs text-[#34432b] shadow-lg"
      role="region"
      aria-label={t(
        "Component details",
        "\u062a\u0641\u0627\u0635\u064a\u0644 \u0627\u0644\u0645\u0643\u0648\u0646",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="float-end px-2 text-lg"
        aria-label={t(
          "Close details",
          "\u0625\u063a\u0644\u0627\u0642 \u0627\u0644\u062a\u0641\u0627\u0635\u064a\u0644",
        )}
      >
        &times;
      </button>
      {category && (
        <p>
          <strong>{t("Category", "\u0627\u0644\u0641\u0626\u0629")}:</strong> {category}
        </p>
      )}
      {part.role && (
        <p className="mt-2">
          <strong>{t("Role", "\u0627\u0644\u062f\u0648\u0631")}:</strong> {part.role}
        </p>
      )}
      {part.reason && (
        <p className="mt-2">
          <strong>{t("Why", "\u0627\u0644\u0633\u0628\u0628")}:</strong> {part.reason}
        </p>
      )}
      {price && (
        <p className="mt-2">
          <strong>
            {t(
              "Exact variant",
              "\u0627\u0644\u0646\u0633\u062e\u0629 \u0627\u0644\u0645\u0637\u0627\u0628\u0642\u0629",
            )}
            :
          </strong>{" "}
          {[price.variant.manufacturer, price.variant.modelNumber, price.variant.packageOrRevision]
            .filter(Boolean)
            .join(" / ") ||
            t(
              "Catalog identity",
              "\u0647\u0648\u064a\u0629 \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c",
            )}
        </p>
      )}
      {onLab && (
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={onLab}>
          <Box size={14} />
          {t(
            "View in 3D",
            "\u0639\u0631\u0636 \u062b\u0644\u0627\u062b\u064a \u0627\u0644\u0623\u0628\u0639\u0627\u062f",
          )}
        </Button>
      )}
    </div>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <article
        ref={card}
        className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#dce1cd] bg-[#faf9ef] shadow-sm"
        onMouseEnter={() => show()}
        onMouseLeave={scheduleClose}
        onFocus={() => show()}
        onBlur={scheduleClose}
      >
        <div className="relative flex h-52 items-center justify-center bg-[#e9eddd] sm:h-60">
          {image ? (
            <img
              src={image}
              alt={part.name}
              loading="lazy"
              className="h-full w-full object-contain p-3"
            />
          ) : catalog ? (
            <Cpu size={56} className="text-[#73805d]" />
          ) : (
            <Package size={56} className="text-[#73805d]" />
          )}
          {!catalog && (
            <span className="absolute start-3 top-3 rounded-full bg-[#fff9ea] px-2 py-1 text-xs font-semibold text-[#66573a]">
              {t("Not in catalog", "غير موجود في الكتالوج")}
            </span>
          )}
          <button
            type="button"
            onClick={() => show(true)}
            aria-expanded={open}
            aria-label={t("Show component details", "عرض تفاصيل المكون")}
            className="absolute end-3 top-3 rounded-full bg-white/90 p-2 text-[#45573b] focus-visible:ring-2"
          >
            <Info size={16} />
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <h4 className="text-base font-bold leading-5 text-[#34432b]">{part.name}</h4>
          {price ? (
            <div>
              <p className="font-bold text-[#405830]">
                {price.amount.toFixed(2)} {price.currency}
              </p>
              <p className="text-xs text-[#68725c]">
                {price.url ? (
                  <a
                    href={price.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2"
                  >
                    {price.source}
                  </a>
                ) : (
                  price.source
                )}{" "}
                {[
                  price.variant.manufacturer,
                  price.variant.modelNumber,
                  price.variant.packageOrRevision,
                ]
                  .filter(Boolean)
                  .join(" / ") ||
                  t(
                    "catalog identity",
                    "\u0647\u0648\u064a\u0629 \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c",
                  )}{" "}
                <span className="block">
                  {t("Last checked", "\u0622\u062e\u0631 \u062a\u062d\u0642\u0642")}:{" "}
                  {date(price.checkedAt)}
                  {price.stale
                    ? ` - ${t("Stale price", "\u0633\u0639\u0631 \u0642\u062f\u064a\u0645")}`
                    : ""}
                </span>
              </p>
            </div>
          ) : estimate ? (
            <div>
              <p className="font-bold text-[#815d36]">
                {formatPriceRange(estimate.low, estimate.high)}
              </p>
              <p className="text-xs text-[#815d36]">
                {t("AI estimate · unverified", "تقدير بالذكاء الاصطناعي · غير مؤكد")} ·{" "}
                {date(estimate.estimatedAt)}
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#68725c]">
              {priceLoading
                ? t("Resolving price…", "جارٍ تحديد السعر…")
                : t("Price unavailable", "السعر غير متاح")}
            </p>
          )}
          {priceIncomplete && (
            <p className="text-xs text-[#815d36]">
              {t("Some price sources could not be checked", "تعذر التحقق من بعض مصادر الأسعار")}
            </p>
          )}
          {catalog && (
            <button
              type="button"
              onClick={onDetails}
              className="w-fit text-start text-xs font-semibold text-[#506b3f] underline underline-offset-4"
            >
              {t("View in Catalog", "عرض في الكتالوج")}
            </button>
          )}
          <div className="mt-auto flex items-center gap-2 border-t border-[#e1e4d5] pt-3">
            <label className="text-xs">
              {t("Qty", "الكمية")}{" "}
              <input
                aria-label={`${t("Quantity", "الكمية")} ${part.name}`}
                type="number"
                min={1}
                max={50}
                value={part.quantity}
                onChange={(e) => onQuantity(Number(e.target.value))}
                className="ms-1 w-14 rounded border border-[#d6dccb] bg-white px-1 py-1"
              />
            </label>
            <button
              type="button"
              aria-label={`${t("Remove", "حذف")} ${part.name}`}
              onClick={onRemove}
              className="ms-auto rounded p-1 text-[#8d5b47]"
            >
              <Trash2 size={17} />
            </button>
          </div>
        </div>

        <PopoverAnchor asChild>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-px w-px"
          />
        </PopoverAnchor>
      </article>
      <PopoverContent
        ref={panel}
        tabIndex={-1}
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        className="w-72 max-w-[calc(100vw-16px)] border-0 bg-transparent p-0 shadow-none"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (focusPanel.current)
            requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
        }}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onMouseEnter={cancelClose}
        onMouseLeave={scheduleClose}
        onFocus={cancelClose}
        onBlur={scheduleClose}
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
