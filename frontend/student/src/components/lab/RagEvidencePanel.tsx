import { electricalVariantOptions } from "../../../../../shared/circuits/electrical-live";
import { useState, useEffect, useRef } from "react";
import { webClient } from "../../../../../shared/auth/web-session";
import { circuitDataForServer, type CircuitModel } from "../../../../../shared/circuits/contracts";
import type { ArchiveData } from "../../../../../shared/contracts/circuits";
import type { WiringLanguage } from "../../../../../shared/contracts/circuit-advisory";
import { CATALOG_MAP } from "@/lib/lab/catalog";
type Answer = {
  graphHash: string;
  evidence: {
    local?: {
      facts: unknown[];
      procedures: {
        id: string;
        title: string;
        expectedBehavior: string;
        netlist: string[][];
        firmware: {
          code: string;
        } | null;
        knownLimitations: string[];
      }[];
      compatibility: {
        controller: string;
        status: string;
        reason: string;
      }[];
      component: {
        missingInformation: string[];
      };
    };
    retrieval?: {
      status: string;
      semantic: string;
      cache: string;
      passages: {
        id: string;
        title: string;
        url: string;
        page: number | null;
        section: string;
        text: string;
        variant: string;
        revision: string;
      }[];
      limitations: string[];
    };
    openAI?: string;
    limitation?: string;
  };
};
export function RagEvidencePanel({
  getData,
  dataKey,
  models,
  language,
  onVariant,
  componentVariants = {},
}: {
  getData: () => ArchiveData;
  dataKey: string;
  models: CircuitModel[];
  language: WiringLanguage;
  onVariant?: ((partId: string, variant: string) => void) | undefined;
  componentVariants?: Record<string, string>;
}) {
  const [partId, setPartId] = useState(""),
    [topic, setTopic] = useState("test"),
    [online, setOnline] = useState(false),
    [ai, setAi] = useState(false),
    [answer, setAnswer] = useState<Answer>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState("");
  const current = useRef("");
  const flight = useRef<AbortController | null>(null);
  const ar = language !== "en";
  const data = getData();
  const selected = data.parts.find((p) => p.id === partId) || data.parts[0];
  const variant = selected
    ? (componentVariants[selected.id] ?? "generic-unverified")
    : "generic-unverified";
  const requestKey = JSON.stringify([dataKey, partId, variant, topic, language, online, ai]);
  current.current = requestKey;
  useEffect(() => {
    flight.current?.abort();
    setBusy(false);
    setAnswer(undefined);
    return () => flight.current?.abort();
  }, [dataKey, variant, topic, partId, language, online, ai]);
  async function run() {
    if (!selected) return;
    setBusy(true);
    setError("");
    const key = dataKey;
    const request = requestKey;
    flight.current?.abort();
    const abort = new AbortController();
    flight.current = abort;
    try {
      const result = await webClient(import.meta.env).authorizedRequest<Answer>(
        "/circuits/advisory/assist",
        "POST",
        {
          data: circuitDataForServer(getData(), models, CATALOG_MAP),
          language,
          componentId: selected.id,
          variant,
          topic,
          analysisConditions: { componentVariants },
          allowOnline: online,
          allowOpenAI: ai,
        },
        abort.signal,
      );
      if (current.current !== request) return;
      setAnswer(result);
      setSnapshot(key);
    } catch {
      if (current.current === request)
        setError(
          ar
            ? "تعذر الاسترجاع؛ الفحص المحلي مستمر."
            : "Retrieval unavailable; local checks continue.",
        );
    } finally {
      if (current.current === request) setBusy(false);
    }
  }
  return (
    <details>
      <summary>
        {ar ? "أدلة القطعة واختبارها — RAG" : "Component evidence and testing — RAG"}
      </summary>
      <label>
        {ar ? "القطعة" : "Component"}{" "}
        <select
          value={selected?.id || ""}
          onChange={(e) => {
            setPartId(e.target.value);
          }}
        >
          {data.parts.map((p) => (
            <option key={p.id} value={p.id}>
              {CATALOG_MAP[p.type]?.name || p.type} · {p.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ar ? "النسخة الكهربائية الفعلية" : "Exact electrical variant"}{" "}
        <select
          value={variant}
          onChange={(e) => {
            if (selected) onVariant?.(selected.id, e.target.value);
          }}
        >
          <option value="generic-unverified">
            {ar ? "غير محددة — لا نفترض التوافق" : "Unspecified — compatibility unknown"}
          </option>
          {selected &&
            electricalVariantOptions(selected.type, selected.modelVersion ?? 1).map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
        </select>
      </label>
      <select
        aria-label="Electrical evidence topic"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
      >
        {[
          "test",
          "supply",
          "ground",
          "gpio",
          "adc",
          "pwm",
          "i2c",
          "spi",
          "uart",
          "protection",
          "troubleshooting",
        ].map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      <label>
        <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} />
        {ar
          ? "اسمح بجلب مصادر تقنية عامة، دون إرسال دارتك."
          : "Allow public technical source retrieval; circuit stays private."}
      </label>
      <label>
        <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} />
        {ar
          ? "OpenAI عند الحاجة: مقتطفات عامة فقط، ضمن سقف الاستهلاك."
          : "OpenAI when needed: public extracts only, budget limited."}
      </label>
      <button disabled={busy || !selected} onClick={() => void run()}>
        {busy
          ? ar
            ? "جارٍ استرجاع الأدلة…"
            : "Retrieving evidence…"
          : ar
            ? "استرجع الأدلة وإرشادات الاختبار"
            : "Retrieve evidence and test procedures"}
      </button>
      {error && <p role="alert">{error}</p>}
      {answer && snapshot === dataKey && (
        <div>
          <small>
            {answer.evidence.openAI || "local"} · {answer.evidence.retrieval?.semantic} · cache:{" "}
            {answer.evidence.retrieval?.cache}
          </small>
          {answer.evidence.local?.procedures.map((p) => (
            <details key={p.id}>
              <summary>{p.title}</summary>
              <p>{p.expectedBehavior}</p>
              <pre dir="ltr">
                {p.netlist.map((w) => w[0] + ":" + w[1] + " ↔ " + w[2] + ":" + w[3]).join("\n")}
              </pre>
              {p.firmware && <pre dir="ltr">{p.firmware.code}</pre>}
              <p>{p.knownLimitations.join(" · ")}</p>
            </details>
          ))}
          {answer.evidence.retrieval?.passages.map((p) => (
            <blockquote key={p.id}>
              <a href={p.url} target="_blank" rel="noreferrer">
                {p.title}
              </a>{" "}
              · {p.page !== null ? "PDF page " + p.page : p.section} · {p.variant} · {p.revision}
              <p>{p.text}</p>
              <small>
                {ar
                  ? "دليل مسترجع غير معتمد تلقائيًا."
                  : "Retrieved evidence; not automatically approved."}
              </small>
            </blockquote>
          ))}
          {answer.evidence.local?.compatibility.map((c) => (
            <p key={c.controller}>
              {c.controller}: {c.status} · {c.reason}
            </p>
          ))}
          {answer.evidence.retrieval?.limitations.map((l) => (
            <p key={l}>{l}</p>
          ))}
          {answer.evidence.limitation && <p>{answer.evidence.limitation}</p>}
        </div>
      )}
    </details>
  );
}
