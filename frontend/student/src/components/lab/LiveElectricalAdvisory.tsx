import { useEffect, useState } from "react";
import type { LiveFinding } from "../../../../../shared/circuits/electrical-live";
import type { WiringLanguage } from "../../../../../shared/contracts/circuit-advisory";
import type { LabEngine } from "@/lib/lab/engine";
export function LiveElectricalAdvisory({
  findings,
  offline,
  pending,
  retrievedCount,
  engine,
  onSelect,
  onReview,
  language,
  onLanguage,
  mode,
  localComplete,
  engineVersion,
  knowledgeVersion,
  serverKnowledgeVersion,
  serverVerified,
}: {
  mode?: "markers" | "panel";
  localComplete?: boolean;
  engineVersion?: string | undefined;
  knowledgeVersion?: string | undefined;
  serverKnowledgeVersion?: string | undefined;
  serverVerified?: boolean | undefined;
  retrievedCount: number;
  findings: LiveFinding[];
  offline: boolean;
  pending: boolean;
  engine: LabEngine | null;
  onSelect: (f: LiveFinding) => void;
  onReview: () => void;
  language: WiringLanguage;
  onLanguage: (l: WiringLanguage) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null),
    [positions, setPositions] = useState<
      {
        f: LiveFinding;
        x: number;
        y: number;
      }[]
    >([]);
  const ar = language !== "en";
  useEffect(() => {
    if (mode === "panel") return;
    const update = () =>
      setPositions(
        findings
          .filter((f) => f.state === "confirmed")
          .slice(0, 8)
          .flatMap((f) => {
            const label = f.pins[0];
            const split = label?.lastIndexOf(":") ?? -1;
            const point =
              label && split > 0
                ? engine?.namedPinScreenPoint(label.slice(0, split), label.slice(split + 1))
                : f.partIds[0]
                  ? engine?.partScreenPoint(f.partIds[0])
                  : null;
            return point?.visible ? [{ f, x: point.x, y: point.y }] : [];
          }),
      );
    update();
    const timer = setInterval(update, 160);
    return () => clearInterval(timer);
  }, [findings, engine, mode]);
  const color = (f: LiveFinding) =>
    f.state === "confirmed" ? "#b42318" : f.state === "conditional" ? "#b65e0a" : "#687583";
  return (
    <>
      {mode !== "panel" && (
        <div className="live-electrical-markers" aria-label="Electrical issue markers">
          {positions.map(({ f, x, y }, i) => (
            <button
              key={f.id}
              style={{
                position: "absolute",
                left: x + 8 + (i % 2) * 12,
                top: y - 18,
                background: color(f),
                color: "white",
                borderRadius: 20,
                width: 26,
                height: 26,
                pointerEvents: "auto",
              }}
              title={f.title}
              aria-label={f.title}
              onClick={() => {
                setExpanded(f.id);
                onSelect(f);
              }}
            >
              {f.state === "confirmed" ? "!" : "i"}
            </button>
          ))}
        </div>
      )}
      {mode !== "markers" && (
        <aside
          className="live-electrical-advisory"
          dir={ar ? "rtl" : "ltr"}
          aria-label="Live electrical validation"
        >
          <header>
            <strong>{ar ? "فحص التشبيك التلقائي" : "Live wiring checks"}</strong>
            <select
              aria-label="Live wiring language"
              value={language}
              onChange={(e) => onLanguage(e.target.value as WiringLanguage)}
            >
              <option value="mixed">عربي + English</option>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </header>
          <small role="status">
            {localComplete
              ? ar
                ? "محرك القواعد الكامل يعمل محليًا، بدون إنترنت أو OpenAI؛ التحقق ضمن الأدلة المتاحة."
                : "Full rule engine running locally without internet or OpenAI; evidence coverage remains bounded."
              : offline
                ? ar
                  ? "الفحص الأساسي المحلي شغّال؛ جاري تجهيز الفحص الكامل."
                  : "Basic offline checks active; full analysis is initializing."
                : pending
                  ? ar
                    ? "الفحص المحلي شغّال، جاري فحص الشبكة كاملة…"
                    : "Local checks active; analyzing complete graph…"
                  : ar
                    ? "تُحدّث النتائج مع كل تعديل، بدون استدعاء OpenAI."
                    : "Updated on every edit without calling OpenAI."}
          </small>
          {pending && (
            <p style={{ color: "#687583" }}>
              {ar
                ? "جارٍ تحليل الدارة؛ لا تعتمد نتيجة قبل اكتمال الفحص."
                : "Circuit analysis pending; wait for the updated findings."}
            </p>
          )}
          {(engineVersion || knowledgeVersion) && (
            <details>
              <summary>
                {ar ? "إصدار المحرك والمعرفة الفعلي" : "Active engine and knowledge release"}
              </summary>
              <small dir="ltr">
                {engineVersion} · {knowledgeVersion}
              </small>
              <p>
                {serverVerified && serverKnowledgeVersion === knowledgeVersion
                  ? ar
                    ? "الخادم: نفس الإصدار، وبصمات قاعدة البيانات متحققة."
                    : "Server: matching release; database checksums verified."
                  : ar
                    ? "الفحص المحلي متاح؛ تحقق إصدار الخادم غير مكتمل لهذه الدارة."
                    : "Local analysis available; server release not yet verified for this circuit."}
              </p>
            </details>
          )}
          {retrievedCount > 0 && (
            <p style={{ color: "#3389bd" }}>
              {ar
                ? "تم استرجاع أدلة للنسخة المختارة؛ ما بتغيّر القواعد المعتمدة تلقائيًا."
                : "Evidence retrieved for the selected variant; authoritative rules are unchanged."}{" "}
              ({retrievedCount})
            </p>
          )}
          {!findings.length && !pending && (
            <p style={{ color: "#526443" }}>
              {ar
                ? "ما اكتشفنا مشكلة ضمن الفحوص المتاحة؛ هذا مش ضمان سلامة."
                : "No issue detected within supported checks; this is not a safety guarantee."}
            </p>
          )}
          {findings
            .filter((f) => f.severity !== "information")
            .map((f) => (
              <section key={f.id} style={{ borderInlineStart: `3px solid ${color(f)}` }}>
                <button
                  onClick={() => {
                    setExpanded(expanded === f.id ? null : f.id);
                    onSelect(f);
                  }}
                  style={{ color: color(f) }}
                >
                  {f.title}
                </button>
                {expanded === f.id && (
                  <div>
                    <p>{f.reason}</p>
                    <p>{f.effect}</p>
                    <p>{f.action}</p>
                    <small>{f.pins.join(" · ")}</small>
                    <p>
                      {ar ? "الأدلة" : "Evidence"}: {f.evidenceIds.join(", ")}
                    </p>
                    <button onClick={onReview}>
                      {ar ? "التفاصيل والمصادر والتصحيحات" : "Evidence and revalidated corrections"}
                    </button>
                  </div>
                )}
              </section>
            ))}
          {findings.some((f) => f.severity === "information") && (
            <details className="live-analysis-details">
              <summary>
                {ar
                  ? "الحسابات والافتراضات وما يحتاج استكمالًا"
                  : "Calculations, assumptions and remaining information"}{" "}
                ({findings.filter((f) => f.severity === "information").length})
              </summary>
              {findings
                .filter((f) => f.severity === "information")
                .map((f) => (
                  <section key={f.id}>
                    <button
                      onClick={() => {
                        setExpanded(expanded === f.id ? null : f.id);
                        onSelect(f);
                      }}
                    >
                      {f.title}
                    </button>
                    {expanded === f.id && (
                      <div>
                        <p>{f.reason}</p>
                        <p>{f.action}</p>
                        <small>{f.pins.join(" · ")}</small>
                        <button onClick={onReview}>
                          {ar ? "المصادر والتفاصيل" : "Sources and details"}
                        </button>
                      </div>
                    )}
                  </section>
                ))}
            </details>
          )}
        </aside>
      )}
    </>
  );
}
