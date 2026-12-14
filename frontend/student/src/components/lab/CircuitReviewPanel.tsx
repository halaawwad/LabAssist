import { RagEvidencePanel } from "./RagEvidencePanel";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ArchiveData } from "../../../../../shared/contracts/circuits";
import type {
  ElectricalAnalysisConditions,
  WiringConfiguration,
  WiringLanguage,
  WiringReview,
  WiringFinding,
  WiringCorrection,
  PinRoles,
} from "../../../../../shared/contracts/circuit-advisory";
import type { CircuitModel } from "../../../../../shared/circuits/contracts";
import { webClient } from "../../../../../shared/auth/web-session";
import { circuitFailure } from "../../../../../shared/circuits/contracts";
export function CircuitReviewPanel({
  getData,
  dataKey,
  models,
  readOnly,
  onHighlight,
  onApply,
  onVariant,
  componentVariants = {},
  analysisConditions = {},
  localReview,
}: {
  getData: () => ArchiveData;
  dataKey: string;
  models: CircuitModel[];
  readOnly: boolean;
  onHighlight: (finding: WiringFinding) => void;
  onApply: (fix: WiringCorrection) => void;
  onVariant?: (partId: string, variant: string) => void;
  componentVariants?: Record<string, string>;
  analysisConditions?: ElectricalAnalysisConditions;
  localReview?: WiringReview | undefined;
}) {
  const [language, setLanguage] = useState<WiringLanguage>("mixed"),
    [question, setQuestion] = useState(""),
    [allowAi, setAllowAi] = useState(false),
    [roles, setRoles] = useState<PinRoles>({}),
    [review, setReview] = useState<WiringReview>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [baseline, setBaseline] = useState(""),
    [resultLanguage, setResultLanguage] = useState<WiringLanguage>(language);
  const [pendingFix, setPendingFix] = useState<WiringCorrection>();
  useEffect(() => {
    if (localReview) {
      setReview(localReview);
      setBaseline(dataKey);
      setResultLanguage(language);
    }
  }, [localReview, dataKey, language]);
  const epoch = useRef(0);
  const current = useRef({ dataKey, language, roles, question, allowAi, readOnly });
  useLayoutEffect(() => {
    current.current = { dataKey, language, roles, question, allowAi, readOnly };
  }, [dataKey, language, roles, question, allowAi, readOnly]);
  const [configuration, setConfiguration] = useState<WiringConfiguration>({
    provider: null,
    available: false,
  });
  useEffect(() => {
    let active = true;
    void webClient(import.meta.env)
      .authorizedRequest<WiringConfiguration>("/circuits/advisory/configuration")
      .then((config) => {
        if (active) setConfiguration(config);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const providerLabel =
    configuration.provider === "gemini"
      ? "Gemini"
      : configuration.provider === "groq"
        ? "Groq"
        : "AI";
  const t = (ar: string, en: string, mixed = ar) =>
    language === "ar" ? ar : language === "en" ? en : mixed;
  const fresh = baseline === dataKey && resultLanguage === language;
  let data: ArchiveData | undefined;
  try {
    data = getData();
  } catch {
    /* Load state is displayed below; never analyze a substituted graph. */
  }
  const used =
    data?.parts.flatMap((p) => {
      const m = models.find((m) => m.id === p.type && m.version === (p.modelVersion ?? 1));
      return (
        m?.pins
          .filter(
            (pin) =>
              [
                "arduino-uno",
                "arduino-nano",
                "arduino-mega",
                "esp32",
                "esp8266",
                "raspberry-pi-4",
              ].includes(p.type) &&
              pin.direction === "io" &&
              data!.wires.some(
                (w) =>
                  (w.from.partId === p.id && w.from.pin === pin.index) ||
                  (w.to.partId === p.id && w.to.pin === pin.index),
              ),
          )
          .map((pin) => ({
            partId: p.id,
            pin: pin.name,
            label: `${p.id} · ${m.name} · ${pin.name}`,
          })) ?? []
      );
    }) ?? [];
  async function analyze() {
    const turn = ++epoch.current,
      key = dataKey,
      lang = language,
      selectedRoles = roles,
      selectedQuestion = question,
      selectedConsent = allowAi;
    setBusy(true);
    setError("");
    try {
      const result = await webClient(import.meta.env).authorizedRequest<WiringReview>(
        "/circuits/advisory",
        "POST",
        {
          data: getData(),
          language: lang,
          question,
          allowAi,
          provider: configuration.provider ?? undefined,
          pinRoles: roles,
          analysisConditions: { ...analysisConditions, componentVariants },
        },
      );
      if (
        turn !== epoch.current ||
        current.current.dataKey !== key ||
        current.current.language !== lang ||
        current.current.roles !== selectedRoles ||
        current.current.question !== selectedQuestion ||
        current.current.allowAi !== selectedConsent
      )
        return;
      setReview(result);
      setBaseline(key);
      setResultLanguage(lang);
    } catch (e) {
      if (turn === epoch.current)
        setError(
          language === "en"
            ? circuitFailure(e)
            : t(
                "تعذر إتمام المراجعة. تحقق من الاتصال وصحة القيم، ثم أعد المحاولة؛ بقيت الدارة كما هي.",
                "Review could not complete. Check the connection and values, then retry; the circuit is unchanged.",
                "الـreview ما اكتملت؛ راجع الاتصال والقيم وحاول كمان مرة. الـcircuit ما تغيرت.",
              ),
        );
    } finally {
      if (turn === epoch.current) setBusy(false);
    }
  }
  async function confirmCorrection() {
    if (!pendingFix || readOnly || busy || !fresh) return;
    const fix = pendingFix,
      key = dataKey,
      lang = language,
      selectedRoles = roles;
    const snapshot = getData();
    setBusy(true);
    setError("");
    try {
      // The backend regenerates corrections and validates their candidate graph.
      // Never send an external AI request when confirming a wiring change.
      const checked = await webClient(import.meta.env).authorizedRequest<WiringReview>(
        "/circuits/advisory",
        "POST",
        {
          data: snapshot,
          language: lang,
          pinRoles: selectedRoles,
          analysisConditions: { ...analysisConditions, componentVariants },
          allowAi: false,
        },
      );
      if (
        current.current.readOnly ||
        current.current.dataKey !== key ||
        current.current.language !== lang ||
        current.current.roles !== selectedRoles ||
        JSON.stringify(getData()) !== JSON.stringify(snapshot)
      ) {
        setError(
          t(
            "تغيرت الدارة؛ أعد الفحص قبل التصحيح.",
            "Circuit changed; review again before applying.",
          ),
        );
        return;
      }
      const valid =
        checked.graphHash === review?.graphHash &&
        checked.findings.some((f) =>
          f.corrections.some(
            (c) =>
              c.id === fix.id &&
              c.kind === fix.kind &&
              c.wireId === fix.wireId &&
              c.end === fix.end &&
              c.partId === fix.partId &&
              c.pinName === fix.pinName &&
              c.pin === fix.pin,
          ),
        );
      if (!valid) {
        setError(
          t(
            "لم يؤكد الفحص الحالي صلاحية التصحيح؛ لم تتغير الدارة.",
            "Current validation did not confirm this correction; wiring is unchanged.",
          ),
        );
        setBaseline("");
        return;
      }
      onApply(fix);
      setPendingFix(undefined);
      setBaseline("");
    } catch {
      setError(
        t(
          "تعذر إعادة التحقق؛ لم يُطبّق التصحيح.",
          "Revalidation failed; correction was not applied.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="circuit-advisory-panel"
      dir={language === "en" ? "ltr" : "rtl"}
      aria-label={t("مراجعة توصيلات الدارة", "Circuit wiring review")}
    >
      <div className="circuit-advisory-controls">
        <label>
          {t("اللغة", "Language")}{" "}
          <select
            aria-label="Wiring review language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as WiringLanguage)}
          >
            <option value="ar">العربية</option>
            <option value="en">English</option>
            <option value="mixed">عربي + English</option>
          </select>
        </label>
        <p>
          {t(
            "نفحص الشبكة والقيم والأطراف، ونربط النتيجة بالأدلة. لا يتغير توصيلك تلقائيًا.",
            "Check the electrical nets, values and pins against source evidence. Your wiring is never changed automatically.",
            "بنفحص الـnets والقيم والـpins بالأدلة؛ ما بنغير wiring تلقائيًا.",
          )}
        </p>
      </div>
      {!!used.length && (
        <details>
          <summary>
            {t(
              "تحديد دور الأطراف متعددة الوظائف — بدون كتابة برنامج",
              "Multifunction pin roles — no code required",
              "حدد GPIO roles — بدون code",
            )}
          </summary>
          <div className="circuit-advisory-roles">
            {used.map((p) => (
              <label key={p.partId + ":" + p.pin}>
                <span dir="ltr">{p.label}</span>
                <select
                  aria-label={p.label}
                  value={roles[p.partId]?.[p.pin] ?? ""}
                  onChange={(e) => {
                    const value = e.target.value;
                    setRoles((old) => {
                      const next = { ...old, [p.partId]: { ...old[p.partId] } };
                      if (value) next[p.partId]![p.pin] = value as "input" | "output";
                      else delete next[p.partId]![p.pin];
                      return next;
                    });
                    setBaseline("");
                  }}
                >
                  <option value="">{t("غير محدد", "Not specified")}</option>
                  <option value="input">{t("إدخال", "Input", "Input")}</option>
                  <option value="output">{t("إخراج", "Output", "Output")}</option>
                </select>
              </label>
            ))}
          </div>
        </details>
      )}
      <label className="circuit-advisory-question">
        {t(
          "سؤالك عن الشبكة، بأي لغة",
          "Your question about this circuit, in any supported language",
          "اسأل عن الـwiring بالعربي أو English أو خليط",
        )}
        <textarea
          value={question}
          maxLength={1000}
          onChange={(e) => {
            setQuestion(e.target.value);
            setBaseline("");
          }}
          placeholder={t(
            "مثال: لماذا هذا الطرف لا يناسب جهد المصدر؟",
            "Example: Why is this pin unsuitable for the supply voltage?",
            "مثال: ليش الـ9V مش مناسب لهاد الـpin؟",
          )}
        />
      </label>
      <details className="lab-optional-explanation">
        <summary>{t("شرح إضافي اختياري", "Optional additional explanation")}</summary>{" "}
        <label className="circuit-advisory-consent">
          <input
            type="checkbox"
            aria-label="AI focus consent"
            disabled={!configuration.available}
            checked={allowAi}
            onChange={(e) => {
              setAllowAi(e.target.checked);
              setBaseline("");
            }}
          />
          {t(
            `استخدم النموذج لتركيز الإجابة على سؤالي؛ أوافق على إرسال السؤال والنتائج والأدلة المختارة إلى ${providerLabel}.`,
            `Use the model to focus on my question; send my question, findings and selected evidence to ${providerLabel}.`,
            `خلي AI يركز على سؤالي؛ أوافق إرسال السؤال والنتائج والأدلة المختارة لـ${providerLabel}.`,
          )}
        </label>
      </details>
      {data && (
        <RagEvidencePanel
          getData={getData}
          dataKey={dataKey}
          models={models}
          language={language}
          onVariant={onVariant}
          componentVariants={componentVariants}
        />
      )}
      <button className="circuit-primary" disabled={busy || !data} onClick={() => void analyze()}>
        {busy
          ? t("جارٍ الفحص…", "Checking…", "جارٍ فحص الـcircuit…")
          : t("افحص الدارة واشرح النتيجة", "Check circuit and explain", "افحص الـcircuit واشرح")}
      </button>
      {!!error && <p role="alert">{error}</p>}
      {review && !fresh && (
        <p role="status">
          {t(
            "تغيرت الدارة أو اللغة أو أدوار الأطراف. أعد الفحص قبل اعتماد النتيجة.",
            "The circuit, language or pin roles changed. Recheck before relying on this result.",
            "الـcircuit أو language أو pin roles تغيرت؛ اعمل check جديد.",
          )}
        </p>
      )}
      {review && fresh && (
        <>
          {review.knowledge && (
            <p>
              {t("قاعدة المعرفة المحلية", "Local knowledge base", "Local knowledge")}:{" "}
              {review.knowledge.version} · {review.knowledge.verifiedFactIds.length}{" "}
              {t("حقائق مرتبطة بالموديلات", "model-scoped facts", "model facts")}
            </p>
          )}
          <p className="circuit-advisory-summary" role="status">
            {review.status === "issues_found"
              ? t(
                  "وُجدت أخطاء تحتاج تصحيحًا",
                  "Wiring errors need correction",
                  "في wiring errors بدها تصحيح",
                )
              : review.status === "needs_information"
                ? t(
                    "توجد تحذيرات أو معلومات تحتاج إكمالًا",
                    "Warnings or additional information need attention",
                    "في warnings أو معلومات بدها تكملة",
                  )
                : t(
                    "لم تُكتشف أخطاء ضمن الفحوص المتاحة",
                    "No errors detected within the available checks",
                    "ما اكتشفنا errors ضمن الفحوص المتاحة",
                  )}
          </p>
          <small>
            {review.ai.status === "consent_required"
              ? t(
                  "تغير مزود المساعدة؛ أعد فتح المساعد لتأكيد الوجهة قبل الإرسال.",
                  "The provider changed; reopen the assistant to confirm the destination.",
                  "الـprovider تغير؛ افتح المساعد من جديد وأكد الوجهة.",
                )
              : review.ai.status === "cached"
                ? t(
                    "تم استرجاع تركيز المساعد من الذاكرة المؤقتة؛ أعيد تنفيذ الفحص المحلي.",
                    "Assistant focus reused from cache; local checks ran again.",
                    "الـAI focus من cache؛ الـlocal checks انعملت كمان مرة.",
                  )
                : review.ai.status === "completed"
                  ? t(
                      "حدّد النموذج النتائج المناسبة للسؤال بعد استرجاع الأدلة.",
                      "The model selected findings relevant to your question from retrieved evidence.",
                      "الـmodel اختار النتائج المناسبة لسؤالك من retrieved evidence.",
                    )
                  : review.ai.status === "not_requested"
                    ? t(
                        "نتيجة القواعد واسترجاع الأدلة المحلي.",
                        "Local rules and evidence retrieval.",
                        "Local rules وevidence retrieval.",
                      )
                    : t(
                        "تعذر استخدام إجابة النموذج؛ بقيت النتائج المحلية الموثقة معروضة.",
                        "Model output was not used; grounded local findings remain available.",
                        "AI output مش مستخدم؛ النتائج المحلية بالأدلة لسه موجودة.",
                      )}
          </small>
          <ol className="circuit-advisory-findings">
            {review.findings.map((f) => (
              <li
                key={f.id}
                data-severity={f.severity}
                data-focused={review.ai.focusIds.includes(f.id)}
              >
                <h3>{f.title}</h3>
                <p dir="auto">{f.pins.join(" ↔ ")}</p>
                <p>
                  <b>{t("السبب: ", "Reason: ")}</b>
                  {f.reason}
                </p>
                <p>
                  <b>{t("الأثر المحتمل: ", "Possible effect: ")}</b>
                  {f.effect}
                </p>
                <p>
                  <b>{t("الخطوة التالية: ", "Next step: ")}</b>
                  {f.action}
                </p>
                <div className="circuit-advisory-actions">
                  <button className="tool-btn" onClick={() => onHighlight(f)}>
                    {t("حدد المكان في الدارة", "Locate in circuit", "حدد مكان الـissue")}
                  </button>
                  {f.corrections.map((fix) => (
                    <button
                      key={fix.id}
                      className="tool-btn"
                      disabled={readOnly || busy}
                      onClick={() => {
                        setPendingFix(fix);
                      }}
                    >
                      {fix.label}
                    </button>
                  ))}
                </div>
                <small>
                  {t("الأدلة: ", "Evidence: ")}
                  {f.evidenceIds
                    .map((id) => review.evidence.find((e) => e.id === id)?.title ?? id)
                    .join(" · ")}
                </small>
              </li>
            ))}
          </ol>
          {pendingFix && (
            <section className="circuit-correction-preview" aria-label="Correction preview">
              <h3>{t("معاينة التصحيح — لم يُطبّق بعد", "Correction preview — not applied")}</h3>
              <p dir="ltr">
                {pendingFix.wireId} · {pendingFix.end} → {pendingFix.partId} · {pendingFix.pinName}
              </p>
              <p>{pendingFix.label}</p>
              <button
                className="tool-btn"
                disabled={busy || readOnly}
                onClick={() => void confirmCorrection()}
              >
                {t("تأكيد التصحيح وإعادة التحقق", "Confirm correction and revalidate")}
              </button>
              <button className="tool-btn" disabled={busy} onClick={() => setPendingFix(undefined)}>
                {t("إلغاء", "Cancel")}
              </button>
            </section>
          )}
          <details>
            <summary>
              {t("المراجع وحدود التحقق", "Sources and verification scope", "Sources وحدود الفحص")}
            </summary>
            {review.evidence.map((e) => (
              <p key={e.id}>
                {e.url ? (
                  <a href={e.url} target="_blank" rel="noreferrer">
                    {e.title}
                  </a>
                ) : (
                  e.title
                )}{" "}
                · {e.section}
              </p>
            ))}
          </details>
          <p className="circuit-advisory-scope">{review.scopeNote}</p>
        </>
      )}
    </section>
  );
}
