import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import {
  isElectricalGuidance,
  isOperatingGuidance,
} from "../../../../../shared/circuits/diagnostic-status";
import { useEffect, useRef, useState } from "react";
import type { CircuitData } from "@/lib/lab/types";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import type { LiveFinding } from "../../../../../shared/circuits/electrical-live";
import type {
  WiringCorrection,
  WiringLanguage,
  WiringReview,
} from "../../../../../shared/contracts/circuit-advisory";
type Status = "error" | "warning" | "information" | "unresolved" | "compatible";
const priority: Record<Status, number> = {
  error: 0,
  warning: 1,
  unresolved: 2,
  information: 3,
  compatible: 4,
};
export function WiringConnections({
  data,
  selectedWire,
  onSelect,
  language,
  onSelectPart,
  findings = [],
  review,
  pending = false,
  onLanguage,
  onLocate,
  onPreview,
  onApply,
  onDetails,
  technical,
  readOnly = false,
  backgroundAnalysis = false,
}: {
  data: CircuitData;
  selectedWire?: string | undefined;
  onSelect: (id: string) => void;
  language: WiringLanguage;
  onSelectPart?: ((id: string) => void) | undefined;
  findings?: LiveFinding[];
  review?: WiringReview | undefined;
  pending?: boolean;
  onLanguage?: ((value: WiringLanguage) => void) | undefined;
  onLocate?: ((partId: string, pinName?: string) => void) | undefined;
  onPreview?: ((fix: WiringCorrection | null) => void) | undefined;
  onApply?: ((fix: WiringCorrection) => void) | undefined;
  onDetails?: (() => void) | undefined;
  technical?: string | undefined;
  readOnly?: boolean;
  backgroundAnalysis?: boolean;
}) {
  const ar = language !== "en",
    [expanded, setExpanded] = useState<string | null>(null),
    [filter, setFilter] = useState<Status | null>(null),
    [preview, setPreview] = useState<string | null>(null);
  const [openColor, setOpenColor] = useState<Status | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>()),
    previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (selectedWire && previous.current !== selectedWire) {
      setExpanded(selectedWire);
      setFilter(null);
      rows.current.get(selectedWire)?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
    previous.current = selectedWire;
  }, [selectedWire]);
  useEffect(() => {
    setPreview(null);
    onPreview?.(null);
  }, [data]);
  const counts = new Map<string, number>(),
    names = new Map<string, string>();
  for (const p of data.parts) {
    const n = (counts.get(p.type) || 0) + 1;
    counts.set(p.type, n);
    names.set(p.id, (CATALOG_MAP[p.type]?.name || p.type) + " · " + n);
  }
  const label = (e: { partId: string; pin: number }) => {
    const p = data.parts.find((p) => p.id === e.partId);
    return {
      part: names.get(e.partId) || e.partId,
      pin: p ? CATALOG_MAP[p.type]?.pins[e.pin]?.name || "?" : "?",
    };
  };
  const endpoint = (e: { partId: string; pin: number }) => e.partId + ":" + label(e).pin;
  const relevant = (f: LiveFinding, w: CircuitData["wires"][number]) =>
    f.wireIds.includes(w.id) ||
    f.pins.some((pin) => [endpoint(w.from), endpoint(w.to)].includes(pin)) ||
    (!f.wireIds.length &&
      !f.pins.length &&
      f.partIds.some((id) => [w.from.partId, w.to.partId].includes(id)));
  const status = (items: LiveFinding[]): Status =>
    items.some((f) => f.severity === "error")
      ? "error"
      : items.some((f) => f.severity === "warning")
        ? "warning"
        : items.some((f) => !isElectricalGuidance(f.code)) || pending || !review
          ? "unresolved"
          : items.length
            ? "information"
            : "compatible";
  const labels: Record<Status, string> = ar
    ? {
        error: "خطأ",
        warning: "مشروط",
        information: "إرشاد",
        unresolved: "غير مكتمل",
        compatible: "متوافق ضمن الفحص",
      }
    : {
        error: "Error",
        warning: "Conditional",
        information: "Guidance",
        unresolved: "Unresolved",
        compatible: "Compatible within checks",
      };
  const colorNames: Record<Status, string> = ar
    ? {
        compatible: "الأخضر",
        warning: "الأصفر",
        error: "الأحمر",
        information: "الأزرق",
        unresolved: "الرمادي",
      }
    : {
        compatible: "Green",
        warning: "Amber",
        error: "Red",
        information: "Blue",
        unresolved: "Grey",
      };
  const colorMeaning: Record<Status, string> = ar
    ? {
        compatible: "لا توجد مشكلة مكتشفة ضمن الفحوص المتاحة؛ هذا لا يثبت التشغيل الفعلي.",
        warning:
          "التوصيلة مشروطة أو تحتاج انتباهًا، وليست مرفوضة تلقائيًا. افتح التوصيلة لمعرفة الشرط قبل اعتمادها.",
        error: "خطأ مكتشف يحتاج تصحيحًا. افتح التوصيلة لمعرفة السبب والحل.",
        information: "معلومة إرشادية تساعدك على فهم التشبيك، وليست خطأ.",
        unresolved: "الفحص غير مكتمل أو المعلومات غير كافية؛ لا يُعتبر تأكيدًا لصحة التوصيلة.",
      }
    : {
        compatible: "No issue detected within supported checks; actual operation is not confirmed.",
        warning:
          "A condition or caution applies, not an automatic rejection. Open the connection and check its conditions before relying on it.",
        error: "A detected error needs correction. Open the connection for its cause and solution.",
        information: "Educational guidance about the wiring, not an error.",
        unresolved:
          "Incomplete analysis or insufficient information; compatibility is not confirmed.",
      };
  const symbols: Record<Status, string> = {
    error: "!",
    warning: "△",
    information: "i",
    unresolved: "·",
    compatible: "✓",
  };
  const connections = data.wires.map((wire, index) => {
    const items = findings.filter((f) => relevant(f, wire));
    return { wire, index, items, status: status(items) };
  });
  const unassigned = findings.filter(
    (f) => !connections.some((c) => c.items.some((item) => item.id === f.id)),
  );
  const missing = findings.filter(
    (f) =>
      f.code === "GROUND" &&
      f.pins.some((raw) => {
        const split = raw.lastIndexOf(":"),
          id = raw.slice(0, split),
          name = raw.slice(split + 1),
          p = data.parts.find((p) => p.id === id);
        const index = p ? CATALOG_MAP[p.type]?.pins.findIndex((pin) => pin.name === name) : -1;
        return (
          (index ?? -1) >= 0 &&
          !data.wires.some((w) => [w.from, w.to].some((e) => e.partId === id && e.pin === index))
        );
      }),
  );
  const detached = [...new Map([...missing, ...unassigned].map((f) => [f.id, f])).values()];
  const stateCount = (state: Status) =>
    state === "error"
      ? findings.filter((f) => f.severity === "error").length
      : state === "warning"
        ? findings.filter((f) => f.severity === "warning").length
        : state === "unresolved"
          ? findings.filter((f) => f.severity === "information" && !isElectricalGuidance(f.code))
              .length
          : connections.filter((c) => c.status === state).length;
  const display = (text: string) =>
    [...names].reduce((value, [id, name]) => value.split(id + ":").join(name + " · "), text);
  const explain = (f: LiveFinding, host: string) => (
    <article
      key={f.id}
      data-status={
        f.severity === "error"
          ? "error"
          : f.severity === "warning"
            ? "warning"
            : isElectricalGuidance(f.code)
              ? "information"
              : "unresolved"
      }
      className="lab-connection-finding"
      data-diagnostic-code={f.code}
      data-diagnostic-kind={
        f.severity === "information" && isOperatingGuidance(f.code)
          ? "operating-note"
          : "electrical-analysis"
      }
      data-diagnostic-id={f.id}
    >
      <strong>{f.title}</strong>
      {f.severity === "information" && isOperatingGuidance(f.code) && (
        <small className="lab-operating-note">
          {ar
            ? "ملاحظة تشغيل، وليست خطأ تشبيك. لا تثبت أن القطعة تعمل فعليًا."
            : "Operating note, not a wiring fault. Actual operation is not established."}
        </small>
      )}
      <p>{display(f.reason)}</p>
      {(f.actual || f.expected) && (
        <dl>
          {f.actual && (
            <>
              <dt>{ar ? "الحالي" : "Actual"}</dt>
              <dd>{f.actual}</dd>
            </>
          )}
          {f.expected && (
            <>
              <dt>{ar ? "المطلوب" : "Expected"}</dt>
              <dd>{f.expected}</dd>
            </>
          )}
        </dl>
      )}
      <p className="lab-connection-correction">{display(f.action)}</p>
      {f.corrections.map((fix) => (
        <div key={fix.id} className="lab-connection-fix">
          <button
            disabled={readOnly || !onApply}
            onClick={() => {
              setPreview(fix.id);
              onPreview?.(fix);
            }}
          >
            {ar ? "معاينة التصحيح" : "Preview correction"} · {display(fix.label)}
          </button>
          {preview === fix.id && (
            <>
              <small>
                {ar
                  ? "معاينة فقط؛ لم تتغيّر الأسلاك. تم فحص الاقتراح بالقواعد المتاحة، وتبقى الشروط غير المحسومة."
                  : "Preview only; wires unchanged. Rechecked within supported rules; unresolved conditions remain."}
              </small>
              <button
                onClick={() => {
                  onApply?.(fix);
                  setPreview(null);
                  onPreview?.(null);
                }}
              >
                {ar ? "تطبيق التصحيح" : "Apply correction"}
              </button>
              <button
                onClick={() => {
                  setPreview(null);
                  onPreview?.(null);
                }}
              >
                {ar ? "إلغاء" : "Cancel"}
              </button>
            </>
          )}
        </div>
      ))}
      <details>
        <summary>{ar ? "تفاصيل" : "Details"}</summary>
        <p>{f.effect}</p>
        <small dir="ltr">{f.pins.join(" · ")}</small>
        {f.relatedConsequences?.map((other, i) => (
          <p key={i}>
            {other.title}: {other.reason}
          </p>
        ))}
        {f.evidenceIds.map((id) => {
          const source = review?.evidence.find((e) => e.id === id);
          return (
            <p key={id}>
              {source ? (
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title} · {source.section}
                </a>
              ) : (
                <span>
                  {ar ? "مرجع محلي" : "Local reference"}: {id}
                </span>
              )}
            </p>
          );
        })}
        {onDetails && (
          <button onClick={onDetails}>
            {ar ? "فتح المراجعة التقنية" : "Open technical review"}
          </button>
        )}
        <small>
          {ar
            ? "فحص ساكن ضمن الأدلة المتاحة؛ لا يضمن السلامة ولا يحاكي التشغيل."
            : "Static checks within available evidence; no safety guarantee or operating simulation."}
        </small>
      </details>
      {connections.filter((c) => c.items.some((item) => item.id === f.id) && c.wire.id !== host)
        .length > 0 && (
        <small>
          {ar ? "نفس السبب مرتبط أيضًا بالتوصيلات" : "Same cause also affects connections"}{" "}
          {connections
            .filter((c) => c.items.some((item) => item.id === f.id) && c.wire.id !== host)
            .map((c) => (
              <button
                className="lab-related-connection"
                key={c.wire.id}
                onClick={() => {
                  setExpanded(c.wire.id);
                  onSelect(c.wire.id);
                }}
              >
                {c.index + 1}
              </button>
            ))}
        </small>
      )}
    </article>
  );
  return (
    <section className="lab-connections" aria-label="Circuit connections" dir={ar ? "rtl" : "ltr"}>
      <header>
        <div className="lab-connection-heading">
          <h2>{ar ? "التوصيلات" : "Connections"}</h2>
          <div
            className="lab-connection-color-dots"
            role="group"
            aria-label={ar ? "معاني ألوان التوصيلات" : "Connection color meanings"}
          >
            {(["compatible", "warning", "error", "information", "unresolved"] as Status[]).map(
              (state) => (
                <Popover
                  key={state}
                  open={openColor === state}
                  onOpenChange={(open) => setOpenColor(open ? state : null)}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      data-status={state}
                      aria-label={
                        ar ? "معنى اللون " + colorNames[state] : colorNames[state] + " meaning"
                      }
                      title={colorNames[state]}
                    >
                      <i aria-hidden="true" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    dir={ar ? "rtl" : "ltr"}
                    side="bottom"
                    align="center"
                    className="lab-connection-color-popover"
                  >
                    <strong>
                      {colorNames[state]} · {labels[state]}
                    </strong>
                    <p>{colorMeaning[state]}</p>
                  </PopoverContent>
                </Popover>
              ),
            )}
          </div>
        </div>
        <span>
          {data.wires.length} {ar ? "سلك" : "wires"} · {data.parts.length} {ar ? "قطعة" : "parts"}
        </span>
        {onLanguage && (
          <select
            aria-label="Live wiring language"
            value={language}
            onChange={(e) => onLanguage(e.target.value as WiringLanguage)}
          >
            <option value="mixed">عربي + English</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
        )}
      </header>
      <div className="lab-connection-summary" aria-label="Circuit diagnostic summary">
        {(["error", "warning", "compatible", "information", "unresolved"] as Status[]).map((s) => (
          <button
            key={s}
            data-status={s}
            aria-pressed={filter === s}
            onClick={() => setFilter(filter === s ? null : s)}
          >
            {stateCount(s)} {labels[s]}
          </button>
        ))}
      </div>
      {backgroundAnalysis && !pending && (
        <small role="status">
          {ar
            ? "جارٍ استرجاع أدلة إضافية؛ الفحص المحلي متاح."
            : "Retrieving additional evidence; local checks remain available."}
        </small>
      )}
      {pending && <small role="status">{ar ? "جارٍ تحديث الفحص…" : "Updating analysis…"}</small>}
      {!data.wires.length && (
        <p>
          {ar
            ? "ما في أسلاك بعد. اسحب من طرف إلى طرف، والتوصيلات بتظهر هون."
            : "No wires yet. Drag between pins; each connection appears here."}
        </p>
      )}
      <ol>
        {connections
          .filter(
            (c) =>
              !filter ||
              c.status === filter ||
              c.items.some((f) =>
                filter === "error"
                  ? f.severity === "error"
                  : filter === "warning"
                    ? f.severity === "warning"
                    : filter === "unresolved"
                      ? f.severity === "information" && !isElectricalGuidance(f.code)
                      : filter === "information"
                        ? f.severity === "information" && isElectricalGuidance(f.code)
                        : false,
              ),
          )
          .map(({ wire: w, index: i, items, status: s }) => {
            const a = label(w.from),
              b = label(w.to),
              open = expanded === w.id;
            return (
              <li
                key={w.id}
                ref={(node) => {
                  if (node) rows.current.set(w.id, node);
                  else rows.current.delete(w.id);
                }}
                data-status={s}
                data-wire-id={w.id}
                className={selectedWire === w.id ? "is-selected" : ""}
              >
                <button
                  aria-label={`${ar ? "حدد التوصيل" : "Select connection"} ${i + 1}: ${a.part} ${a.pin} — ${b.part} ${b.pin}`}
                  aria-pressed={selectedWire === w.id}
                  aria-expanded={open}
                  onClick={() => {
                    setExpanded(open ? null : w.id);
                    onSelect(w.id);
                  }}
                >
                  <span className="lab-connection-number">{i + 1}</span>
                  <span className="lab-connection-ends">
                    <span>
                      {a.part} <b dir="ltr">{a.pin}</b>
                    </span>
                    <span aria-hidden="true">↕</span>
                    <span>
                      {b.part} <b dir="ltr">{b.pin}</b>
                    </span>
                  </span>
                  <span
                    className="lab-connection-status"
                    role="img"
                    aria-label={labels[s]}
                    title={labels[s]}
                  >
                    {symbols[s]}
                  </span>
                  <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
                </button>
                {open && (
                  <div className="lab-connection-body">
                    {items.length ? (
                      <>
                        {items
                          .filter((f) => f.severity !== "information")
                          .sort((a, b) => priority[a.severity] - priority[b.severity])
                          .map((f) => explain(f, w.id))}
                        {items.some(
                          (f) => f.severity === "information" && isElectricalGuidance(f.code),
                        ) && (
                          <details className="lab-guidance-connection">
                            <summary>
                              {ar ? "إرشادات وملاحظات تشغيل" : "Guidance and operating notes"} (
                              {
                                items.filter(
                                  (f) =>
                                    f.severity === "information" && isElectricalGuidance(f.code),
                                ).length
                              }
                              )
                            </summary>
                            {items
                              .filter(
                                (f) => f.severity === "information" && isElectricalGuidance(f.code),
                              )
                              .map((f) => explain(f, w.id))}
                          </details>
                        )}
                        {items.some(
                          (f) => f.severity === "information" && !isElectricalGuidance(f.code),
                        ) && (
                          <details className="lab-unresolved-connection">
                            <summary>
                              {ar
                                ? "تحليل إضافي وشروط غير محسومة"
                                : "Additional analysis and unresolved conditions"}{" "}
                              (
                              {
                                items.filter(
                                  (f) =>
                                    f.severity === "information" && !isElectricalGuidance(f.code),
                                ).length
                              }
                              )
                            </summary>
                            {items
                              .filter(
                                (f) =>
                                  f.severity === "information" && !isElectricalGuidance(f.code),
                              )
                              .map((f) => explain(f, w.id))}
                          </details>
                        )}
                      </>
                    ) : (
                      <p>
                        {s === "compatible"
                          ? ar
                            ? "لا توجد مشكلة مكتشفة ضمن الفحوص المتاحة."
                            : "No issue detected within supported checks."
                          : ar
                            ? "التحليل غير مكتمل لهذه التوصيلة؛ لا يُعتبر تأكيد صحة."
                            : "Analysis is incomplete; this is not confirmed compatibility."}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
      </ol>
      {!!detached.length && (
        <details className="lab-circuit-notes">
          <summary>
            {ar ? "ملاحظات القطع والدارة" : "Component and circuit notes"} ({detached.length})
          </summary>
          {detached.map((f) => (
            <details
              key={f.id}
              data-status={
                f.severity === "error"
                  ? "error"
                  : f.severity === "warning"
                    ? "warning"
                    : isElectricalGuidance(f.code)
                      ? "information"
                      : "unresolved"
              }
            >
              <summary>{f.title}</summary>
              {explain(f, "")}
              {f.pins.map((raw) => {
                const split = raw.lastIndexOf(":");
                return (
                  <button
                    key={raw}
                    onClick={() => onLocate?.(raw.slice(0, split), raw.slice(split + 1))}
                  >
                    {ar ? "حدد الطرف" : "Locate terminal"} · {raw}
                  </button>
                );
              })}
              {!f.pins.length &&
                f.partIds.map((id) => (
                  <button key={id} onClick={() => onLocate?.(id)}>
                    {ar ? "حدد القطعة" : "Locate component"} · {names.get(id)}
                  </button>
                ))}
            </details>
          ))}
        </details>
      )}
      {onSelectPart && !!data.parts.length && (
        <details className="lab-component-shortcuts">
          <summary>
            {ar
              ? "قطع الدارة - اختر قطعة لتوصيل أطرافها"
              : "Circuit components - select to connect pins"}{" "}
            ({data.parts.length})
          </summary>
          {data.parts.map((p) => (
            <button
              className="lab-part-shortcut"
              key={p.id}
              aria-label={`Select component ${p.id}`}
              onClick={() => onSelectPart(p.id)}
            >
              {names.get(p.id)}
            </button>
          ))}
        </details>
      )}
      <details className="lab-connection-technical">
        <summary>{ar ? "تفاصيل الفحص" : "Analysis details"}</summary>
        <small dir="ltr">{technical}</small>
        <p>
          {ar
            ? "الأخضر يعني عدم اكتشاف مشكلة ضمن الفحوص المدعومة فقط. المعلومات غير المعروفة لا تُعتبر آمنة."
            : "Green means no issue detected within supported checks only. Unknown information is not safe."}
        </p>
      </details>
    </section>
  );
}
