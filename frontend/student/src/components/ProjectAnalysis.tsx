import { useAnalysisPersistence } from "../../../../shared/project-work/useAnalysisPersistence";
import { loadComponentAssets } from "../../../../shared/lab/componentAsset";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { History, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ComponentSuggestionCard } from "@/components/ComponentSuggestionCard";
import { CatalogPartDialog } from "@/components/market/CatalogPartDialog";
import { usePartPreviews } from "@/lib/lab/usePartPreviews";
import { localPartForKey } from "@/lib/market/partKeys";
import { useMarketClient } from "@/lib/market/session";
import type { Category, Part as CatalogPart, PartDetail, Variant } from "@/lib/market/client";
import {
  selectPrice,
  formatPriceRange,
  type SelectedPrice,
  type PriceEstimate,
} from "@/lib/market/projectPrices";
import type { FinanceClient } from "../../../../shared/project-work/useProjectFinance";
import { webClient } from "../../../../shared/auth/web-session";

type Part = { name: string; identity?: string; quantity: number; role: string; reason: string };
const missingLookup = (part: Part) => part.identity?.trim() || part.name;
type Suggested = Part & { key: string };
type Analysis = {
  language: "en" | "ar";
  summary: string;
  parts: Suggested[];
  missing: Part[];
  dropped: number;
};
type Saved = {
  id: string;
  catalogKey: string | null;
  name: string;
  quantity: number;
  revision: number;
};
type Data = { part: PartDetail; price: SelectedPrice | null; incomplete: boolean };

export function ProjectAnalysis({
  projectId,
  finance,
}: {
  projectId?: string | undefined;
  finance?: FinanceClient | undefined;
}) {
  const client = useMarketClient(),
    navigate = useNavigate(),
    previews = usePartPreviews();
  const [result, setResult] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false);
  const [resolvingName, setResolvingName] = useState("");
  const [generationStage, setGenerationStage] = useState("queued");
  const analysisFlight = useRef(false);
  const restoredProject = useRef<string | undefined>(undefined);
  const resolveFlight = useRef(false);
  const [resolveError, setResolveError] = useState<{ name: string; message: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string | null>(null),
    [addKey, setAddKey] = useState("");
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalog, setCatalog] = useState<CatalogPart[]>([]),
    [categories, setCategories] = useState<Category[]>([]);
  const [estimates, setEstimates] = useState<Record<string, PriceEstimate>>({});
  const [estimateLoading, setEstimateLoading] = useState(false);
  const [estimateError, setEstimateError] = useState(false),
    [estimateRetry, setEstimateRetry] = useState(0);
  const [data, setData] = useState<Record<string, Data | null>>({});
  const [storedModels, setStoredModels] = useState<
    Record<string, NonNullable<PartDetail["generated"]>>
  >({});
  useEffect(() => {
    void loadComponentAssets(Object.values(storedModels), (uri) => client.componentAsset(uri));
  }, [storedModels, client]);
  const [saved, setSaved] = useState<Saved[]>([]),
    [savedError, setSavedError] = useState("");
  const [savedRevision, setSavedRevision] = useState(0);
  const persistence = useAnalysisPersistence<
    Analysis,
    Record<string, Data | null>,
    Record<string, PriceEstimate>
  >(webClient(import.meta.env), projectId, result ? { result, data, estimates } : null);
  const { description, setDescription } = persistence;
  const restoreAnalysis = (row: (typeof persistence.analyses)[number], updateDraft = true) => {
    const snapshot = persistence.open(row, updateDraft);
    setResult(snapshot.result);
    setData(snapshot.data);
    setEstimates(snapshot.estimates);
    // Refresh the catalog model, not the saved prices or analysis, so corrected models replace legacy snapshots.
    for (const item of snapshot.result.parts.filter((item) => item.key.startsWith("generated-"))) {
      void client
        .part(item.key)
        .then((part) => {
          if (part.generated?.id === item.key)
            setStoredModels((current) => ({ ...current, [item.key]: part.generated! }));
        })
        .catch(() => {});
    }
    setStoredModels(
      Object.fromEntries(
        Object.entries(snapshot.data).flatMap(([key, value]) =>
          value?.part.generated?.id === key ? [[key, value.part.generated]] : [],
        ),
      ),
    );
    setEstimateLoading(false);
    setEstimateError(false);
  };
  useEffect(() => {
    if (projectId && persistence.analyses[0] && restoredProject.current !== projectId) {
      restoredProject.current = projectId;
      restoreAnalysis(persistence.analyses[0], false);
    }
  }, [projectId, persistence.analyses]);
  const ar = result?.language === "ar",
    t = (en: string, arabic: string) => (ar ? arabic : en);
  useEffect(() => {
    let live = true;
    void (async () => {
      const parts: CatalogPart[] = [],
        cats: Category[] = [];
      let cursor: string | null = null;
      do {
        const page = await client.parts({ limit: 100, cursor });
        parts.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      do {
        const page = await client.categories({ limit: 100, cursor });
        cats.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      if (live) {
        setCatalog(parts);
        setCategories(cats);
        setCatalogReady(true);
      }
    })().catch(() => {
      if (live) setError("Could not load the catalog. Please retry.");
    });
    return () => {
      live = false;
    };
  }, [client]);
  useEffect(() => {
    let live = true;
    if (!projectId) {
      setSaved([]);
      return;
    }
    setSavedError("");
    void webClient(import.meta.env)
      .authorizedRequest<Saved[]>(`/projects/${projectId}/bom`)
      .then((rows) => {
        if (live) setSaved(rows);
      })
      .catch(() => {
        if (live) setSavedError("Could not load the project BOM.");
      });
    return () => {
      live = false;
    };
  }, [projectId, savedRevision, finance?.data]);
  // A recommendation may be called missing even though an exact generated catalog name already exists.
  // Read that stored model directly; this path never starts component generation.
  const missingModels = (result?.missing ?? []).flatMap((item) => {
    const requested = [item.name, missingLookup(item)].map((value) =>
      value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase(),
    );
    const matches = catalog.filter((part) =>
      [part.nameEn, part.nameAr].some((name) =>
        requested.includes(name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()),
      ),
    );
    return matches.length === 1 && matches[0]!.key.startsWith("generated-")
      ? [{ key: matches[0]!.key, name: item.name }]
      : [];
  });
  const missingModelKeys = JSON.stringify(missingModels);
  useEffect(() => {
    let active = true;
    for (const { key: id, name } of JSON.parse(missingModelKeys) as {
      key: string;
      name: string;
    }[]) {
      if (!storedModels[id])
        void client
          .part(id)
          .then((part) => {
            if (active && part.generated?.id === id)
              setStoredModels((old) => ({ ...old, [id]: part.generated! }));
          })
          .catch(() => {});
      void webClient(import.meta.env)
        .authorizedRequest<{ estimate: PriceEstimate | null }>(
          `/project-analysis/price-estimates/stored?identity=${encodeURIComponent(`catalog:${id}`)}`,
        )
        .then((response) => {
          if (active && response.estimate)
            setEstimates((old) => ({
              ...old,
              [`missing:${name}`]: { ...response.estimate!, id: `missing:${name}` },
            }));
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [client, missingModelKeys]);
  const keys = result?.parts.map((p) => p.key).join("|") ?? "";
  useEffect(() => {
    let live = true;
    for (const key of keys ? keys.split("|") : []) {
      if (key in data) continue;
      void (async () => {
        try {
          const part = await client.part(key);
          if (live && part.generated?.id === key) {
            setStoredModels((old) => ({ ...old, [key]: part.generated! }));
            void webClient(import.meta.env)
              .authorizedRequest<{ estimate: PriceEstimate | null }>(
                `/project-analysis/price-estimates/stored?identity=${encodeURIComponent(`catalog:${key}`)}`,
              )
              .then((response) => {
                if (live && response.estimate)
                  setEstimates((old) => ({ ...old, [`catalog:${key}`]: response.estimate! }));
              })
              .catch(() => {});
          }
          const variants: Variant[] = [];
          let cursor: string | null = null;
          do {
            const page = await client.variants(key, { limit: 100, cursor });
            variants.push(...page.items);
            cursor = page.nextCursor;
          } while (cursor && variants.length < 300);
          const exact = variants.filter((v) => v.exact);
          const comparisons = await Promise.allSettled(
            exact.map((v) => client.shopPrices({ variantId: v.id, quantity: 1 })),
          );
          const rows = comparisons.flatMap((outcome, i) =>
            outcome.status === "fulfilled"
              ? [{ comparison: outcome.value, variant: exact[i]! }]
              : [],
          );
          if (live)
            setData((current) => ({
              ...current,
              [key]: {
                part,
                price: selectPrice(rows),
                incomplete: !!cursor || comparisons.some((x) => x.status === "rejected"),
              },
            }));
        } catch {
          if (live) setData((current) => ({ ...current, [key]: null }));
        }
      })();
    }
    return () => {
      live = false;
    };
  }, [keys, client]); // price data is fetched once per selected key
  const missingNames = result?.missing.map(missingLookup).join("|") ?? "";
  useEffect(() => {
    if (persistence.restored || !result || result.parts.some((p) => !(p.key in data))) return;
    const catalogKeys = result.parts
      .filter(
        (p) =>
          !p.key.startsWith("generated-") && !data[p.key]?.price && !estimates[`catalog:${p.key}`],
      )
      .map((p) => p.key);
    const names = catalogReady
      ? result.missing
          .filter(
            (p) =>
              !missingModels.some((match) => match.name === p.name) &&
              !estimates[`missing:${missingLookup(p)}`],
          )
          .map(missingLookup)
      : [];
    if (!catalogKeys.length && !names.length) return;
    let live = true;
    setEstimateLoading(true);
    setEstimateError(false);
    void webClient(import.meta.env)
      .authorizedRequest<{ estimates: PriceEstimate[] }>(
        "/project-analysis/price-estimates",
        "POST",
        { catalogKeys, missingNames: names },
      )
      .then((response) => {
        if (live) {
          setEstimates((current) => ({
            ...current,
            ...Object.fromEntries(response.estimates.map((item) => [item.id, item])),
          }));
          const received = new Set(response.estimates.map((item) => item.id));
          setEstimateError(
            [
              ...catalogKeys.map((key) => `catalog:${key}`),
              ...names.map((name) => `missing:${name}`),
            ].some((id) => !received.has(id)),
          );
        }
      })
      .catch(() => {
        if (live) setEstimateError(true);
      })
      .finally(() => {
        if (live) setEstimateLoading(false);
      });
    return () => {
      live = false;
    };
  }, [keys, missingNames, data, estimateRetry, catalogReady, missingModelKeys]);
  async function analyze(event: FormEvent) {
    event.preventDefault();
    if (analysisFlight.current || !description.trim()) return;
    analysisFlight.current = true;
    setLoading(true);
    setError("");
    setNotice("");

    try {
      const original = description.trim();
      if (projectId) {
        const row = await webClient(import.meta.env).authorizedRequest<
          (typeof persistence.analyses)[number] & { reused: boolean }
        >(`/project-analysis/projects/${projectId}`, "POST", { description: original });
        const snapshot = persistence.adopt(row, row.reused);
        setResult(snapshot.result);
        setData(snapshot.data);
        setEstimates(snapshot.estimates);
        setEstimateError(false);
      } else {
        const analysis = await webClient(import.meta.env).authorizedRequest<Analysis>(
          "/project-analysis",
          "POST",
          { description: original },
        );
        persistence.setRestored(false);
        setResult(analysis);
        setData({});
        setEstimates({});
        setEstimateError(false);
      }
    } catch (cause) {
      setError(
        (cause as { status?: number }).status === 401
          ? "Please sign in with your student account."
          : "Analysis is unavailable. Please try again.",
      );
    } finally {
      analysisFlight.current = false;
      setLoading(false);
    }
  }
  const add = (part: CatalogPart) => {
    setResult((current) =>
      current && !current.parts.some((p) => p.key === part.key)
        ? {
            ...current,
            parts: [
              ...current.parts,
              {
                key: part.key,
                name: ar ? part.nameAr : part.nameEn,
                quantity: 1,
                role: "",
                reason: "",
              },
            ],
          }
        : current,
    );
    setNotice("");
  };
  const update = (kind: "parts" | "missing", index: number, quantity: number | null) =>
    setResult((current) => {
      if (!current) return current;
      const items = [...current[kind]];
      if (quantity === null) items.splice(index, 1);
      else items[index] = { ...items[index]!, quantity: Math.max(1, Math.min(50, quantity || 1)) };
      setNotice("");
      return { ...current, [kind]: items };
    });
  async function save() {
    if (!result || !projectId || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await webClient(import.meta.env).authorizedRequest(
        `/projects/${projectId}/bom/suggestions`,
        "POST",
        {
          items: [
            ...result.parts.map(({ key, ...part }) => ({ ...part, catalogKey: key })),
            ...result.missing,
          ],
        },
      );
      setNotice(t("Saved to the project BOM.", "تم الحفظ في قائمة مكونات المشروع."));
      setSavedRevision((v) => v + 1);
      void finance?.reload();
    } catch {
      setError(
        t(
          "Could not save. Check your project membership and try again.",
          "تعذر الحفظ. تحقق من عضويتك في المشروع وحاول مجددًا.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }
  async function editSaved(item: Saved, quantity: number | null) {
    if (!projectId || saving) return;
    setSaving(true);
    setSavedError("");
    try {
      await webClient(import.meta.env).authorizedRequest(
        `/projects/${projectId}/bom/${item.id}/suggestion`,
        "PATCH",
        {
          expectedRevision: item.revision,
          ...(quantity === null ? { remove: true } : { quantity }),
        },
      );
      setSavedRevision((v) => v + 1);
      void finance?.reload();
    } catch {
      setSavedError(
        t(
          "Could not update the BOM. Reload and try again.",
          "Could not update the BOM. Reload and try again.",
        ),
      );
      setSavedRevision((v) => v + 1);
    } finally {
      setSaving(false);
    }
  }
  const verifiedTotal =
    result?.parts.reduce((sum, p) => {
      const price = data[p.key]?.price;
      return sum + (price?.currency === "ILS" ? price.amount * p.quantity : 0);
    }, 0) ?? 0;
  const localReferenceTotal =
    result?.parts.reduce((sum, p) => {
      const price = data[p.key]?.price;
      return (
        sum +
        (price?.currency === "ILS" && ["Technolab", "PIC Industrial"].includes(price.source)
          ? price.amount * p.quantity
          : 0)
      );
    }, 0) ?? 0;
  const otherTotals = (result?.parts ?? []).reduce<Record<string, number>>((totals, part) => {
    const price = data[part.key]?.price;
    if (price && price.currency !== "ILS")
      totals[price.currency] = (totals[price.currency] ?? 0) + price.amount * part.quantity;
    return totals;
  }, {});
  const estimateTotal = [
    ...(result?.parts ?? [])
      .filter((p) => !data[p.key]?.price)
      .map((p) => ({ part: p, estimate: estimates[`catalog:${p.key}`] })),
    ...(result?.missing ?? []).map((p) => ({
      part: p,
      estimate: estimates[`missing:${missingLookup(p)}`],
    })),
  ].reduce(
    (sum, x) => ({
      low: sum.low + (x.estimate?.low ?? 0) * x.part.quantity,
      high: sum.high + (x.estimate?.high ?? 0) * x.part.quantity,
    }),
    { low: 0, high: 0 },
  );
  const hasVerified = (result?.parts ?? []).some((p) => data[p.key]?.price?.currency === "ILS");
  const hasEstimates =
    (result?.parts ?? []).some((p) => !data[p.key]?.price && !!estimates[`catalog:${p.key}`]) ||
    (result?.missing ?? []).some((p) => !!estimates[`missing:${missingLookup(p)}`]);
  const unpriced = result
    ? [
        ...result.parts.filter((p) => {
          const price = data[p.key]?.price;
          return price ? price.currency !== "ILS" : !estimates[`catalog:${p.key}`];
        }),
        ...result.missing.filter((p) => !estimates[`missing:${missingLookup(p)}`]),
      ]
    : [];
  const missingPrices = unpriced.length;
  const card = (part: Part, kind: "parts" | "missing", index: number) => {
    const key = kind === "parts" ? (part as Suggested).key : null;
    const local = key ? localPartForKey(key) : null,
      info = key ? data[key] : null;
    const category = categories.find((c) => c.id === info?.part.categoryId);
    const lookup = missingLookup(part),
      cardId = key ?? `missing:${lookup}`;
    const requested = [part.name, lookup].map((value) =>
      value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase(),
    );
    const matches = !key
      ? catalog.filter((p) =>
          [p.nameEn, p.nameAr].some((name) =>
            requested.includes(name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()),
          ),
        )
      : [];
    const definition =
      storedModels[
        key ??
          (matches.length === 1 && matches[0]!.key.startsWith("generated-") ? matches[0]!.key : "")
      ];
    return (
      <div key={key ?? `missing-${index}`}>
        <ComponentSuggestionCard
          key={key ?? `missing-${index}`}
          part={part}
          catalog={!!key}
          image={local ? previews[local.model] : undefined}
          definition={definition}
          category={ar ? category?.nameAr : category?.nameEn}
          price={info?.price}
          estimate={estimates[key ? `catalog:${key}` : `missing:${lookup}`]}
          priceLoading={estimateLoading || (!!key && info === undefined)}
          priceIncomplete={info?.incomplete}
          arabic={ar}
          open={expanded === cardId}
          onToggle={() => setExpanded(expanded === cardId ? null : cardId)}
          missingAction={
            !key ? (
              <>
                <Button
                  variant="secondary"
                  disabled={!!resolvingName}
                  onClick={() => {
                    if (resolveFlight.current) return;
                    resolveFlight.current = true;
                    setResolvingName(lookup);
                    setResolveError(null);
                    void client
                      .resolveComponent(lookup, setGenerationStage)
                      .then((found) => {
                        setResult((current) => {
                          const index =
                            current?.missing.findIndex((p) => missingLookup(p) === lookup) ?? -1;
                          if (!current || index < 0) return current;
                          const latest = current.missing[index]!;
                          return {
                            ...current,
                            missing: current.missing.filter((_, i) => i !== index),
                            parts: current.parts.some((p) => p.key === found.key)
                              ? current.parts
                              : [...current.parts, { ...latest, key: found.key }],
                          };
                        });
                      })
                      .catch((e) =>
                        setResolveError({
                          name: lookup,
                          message:
                            e instanceof Error ? e.message : "Could not generate this component.",
                        }),
                      )
                      .finally(() => {
                        resolveFlight.current = false;
                        setResolvingName("");
                      });
                  }}
                >
                  {resolvingName === lookup ? (
                    <>
                      <Loader2 className="animate-spin" size={15} />{" "}
                      {(
                        {
                          "provider-retry-2": "Provider busy; retrying (2 of 3)",
                          "provider-retry-3": "Provider busy; retrying (3 of 3)",
                          discovery: "Searching for references",
                          extraction: "Analyzing physical details",
                          "production-rendering": "Building 3D model",
                          "visual-verification": "Verifying model",
                          "interactive-validation": "Checking lab interaction",
                          "catalog-persistence": "Saving approved model",
                        } as Record<string, string>
                      )[generationStage] ?? "Generating component..."}
                    </>
                  ) : resolveError?.name === lookup ? (
                    "Retry"
                  ) : (
                    "Find or generate catalog component"
                  )}
                </Button>
                {resolveError?.name === lookup && (
                  <p role="alert" className="text-sm text-destructive">
                    {resolveError.message}
                  </p>
                )}
              </>
            ) : undefined
          }
          onDetails={() => setSelected(key)}
          onLab={
            local
              ? () =>
                  navigate({
                    to: "/lab",
                    search: { add: local.model, request: Date.now().toString() },
                  })
              : key?.startsWith("generated-")
                ? () =>
                    void navigate({
                      to: "/lab",
                      search: { add: key, request: Date.now().toString() },
                    })
                : undefined
          }
          onQuantity={(quantity) => update(kind, index, quantity)}
          onRemove={() => update(kind, index, null)}
        />
      </div>
    );
  };
  return (
    <section className="insight-paper mb-4" aria-labelledby="analysis-title">
      <div className="insight-section-heading">
        <div>
          <p className="insight-eyebrow">AI PROJECT ANALYSIS</p>
          <h2 id="analysis-title">Describe your project · صف مشروعك</h2>
        </div>
        <Sparkles aria-hidden="true" />
      </div>
      <form onSubmit={analyze} className="mt-4 space-y-3">
        <label htmlFor="analysis-description" className="text-sm font-semibold">
          What would you like to build? · ماذا تريد أن تبني؟
        </label>
        <textarea
          id="analysis-description"
          dir="auto"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={2000}
          className="min-h-24 w-full rounded-xl border border-border bg-card p-3 text-sm"
          placeholder="Describe your idea in Arabic or English"
        />
        <div>
          <Button type="submit" disabled={loading || !description.trim()}>
            {loading && <Loader2 className="animate-spin" size={15} />}{" "}
            {loading ? "Analyzing…" : "Suggest components"}
          </Button>
        </div>
      </form>
      {persistence.draftSaved && (
        <p className="mt-1 text-xs text-muted-foreground">Draft saved automatically</p>
      )}
      {persistence.persistenceError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {persistence.persistenceError}{" "}
          {persistence.canRetrySave && (
            <Button type="button" size="sm" variant="ghost" onClick={persistence.retrySave}>
              Retry saving analysis
            </Button>
          )}
        </p>
      )}
      {persistence.analyses.length > 0 && (
        <div className="mt-3 space-y-1">
          <p className="text-sm font-semibold">Saved Analyses</p>
          {persistence.analyses.map((row) => (
            <button
              type="button"
              key={row.id}
              className="block text-left text-sm underline"
              onClick={() => restoreAnalysis(row)}
            >
              <History size={14} className="inline" /> {row.title} -{" "}
              {new Date(row.createdAt).toLocaleDateString()} -{" "}
              {row.snapshot.result.parts.length + row.snapshot.result.missing.length} components
            </button>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm">
          {notice}
        </p>
      )}
      {result && (
        <div className="mt-5 space-y-4" dir={ar ? "rtl" : "ltr"} lang={result.language}>
          <p className="text-sm text-muted-foreground">{result.summary}</p>
          <div className="rounded-xl bg-[#e9ecdc]/70 p-3 text-sm">
            <p>
              {result.parts.length}{" "}
              {t(
                "catalog components",
                "\u0645\u0643\u0648\u0646\u0627\u062a \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c",
              )}{" "}
              - {result.missing.length}{" "}
              {t(
                "missing from catalog",
                "\u063a\u064a\u0631 \u0645\u0648\u062c\u0648\u062f\u0629 \u0641\u064a \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c",
              )}
            </p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                void navigator.clipboard
                  .writeText(
                    [...result.parts, ...result.missing]
                      .map((p) => `${p.name} x ${p.quantity}`)
                      .join("\n"),
                  )
                  .then(() => setNotice("List copied."))
                  .catch(() => setNotice("Could not copy the list."))
              }
            >
              {t("Copy list", "\u0646\u0633\u062e \u0627\u0644\u0642\u0627\u0626\u0645\u0629")}
            </Button>
            <p className="text-base font-semibold">
              <strong>
                {t(
                  "Combined project cost",
                  "\u062a\u0643\u0644\u0641\u0629 \u0627\u0644\u0645\u0634\u0631\u0648\u0639 \u0627\u0644\u062a\u0642\u062f\u064a\u0631\u064a\u0629",
                )}
                :{" "}
                {hasVerified || hasEstimates
                  ? formatPriceRange(
                      verifiedTotal + estimateTotal.low,
                      verifiedTotal + estimateTotal.high,
                    )
                  : "--"}
              </strong>
              {missingPrices > 0 && (
                <span>
                  {" "}
                  ({t("incomplete", "\u063a\u064a\u0631 \u0645\u0643\u062a\u0645\u0644")})
                </span>
              )}
            </p>
            <p>
              <strong>
                {t(
                  "Stored local reference prices",
                  "\u0623\u0633\u0639\u0627\u0631 \u0645\u0624\u0643\u062f\u0629",
                )}
                : {localReferenceTotal.toFixed(2)} ILS
              </strong>
            </p>
            {verifiedTotal !== localReferenceTotal && (
              <p>Other reference prices: {(verifiedTotal - localReferenceTotal).toFixed(2)} ILS</p>
            )}
            <p>
              {Object.entries(otherTotals).map(([currency, value]) => (
                <span key={currency} className="block">
                  {t(
                    "Stored local reference prices",
                    "\u0623\u0633\u0639\u0627\u0631 \u0645\u0624\u0643\u062f\u0629",
                  )}
                  : {value.toFixed(2)} {currency}
                </span>
              ))}
            </p>
            <p>
              <strong>
                {t(
                  "Unverified AI estimates",
                  "\u062a\u0642\u062f\u064a\u0631\u0627\u062a \u063a\u064a\u0631 \u0645\u0624\u0643\u062f\u0629",
                )}
                : {hasEstimates ? formatPriceRange(estimateTotal.low, estimateTotal.high) : "--"}
              </strong>
            </p>
            <p>
              {missingPrices
                ? t(
                    `Incomplete: ${missingPrices} item(s) have no ILS price.`,
                    `\u0627\u0644\u0645\u062c\u0645\u0648\u0639 \u063a\u064a\u0631 \u0645\u0643\u062a\u0645\u0644: ${missingPrices} \u0639\u0646\u0627\u0635\u0631 \u0628\u062f\u0648\u0646 \u0633\u0639\u0631 \u0628\u0627\u0644\u0634\u064a\u0643\u0644.`,
                  )
                : t(
                    "Shipping and taxes may be excluded; estimates are not shop prices.",
                    "\u0627\u0644\u0623\u0633\u0639\u0627\u0631 \u0644\u0627 \u062a\u0634\u0645\u0644 \u0627\u0644\u0634\u062d\u0646 \u0648\u0627\u0644\u0636\u0631\u0627\u0626\u0628\u061b \u0627\u0644\u062a\u0642\u062f\u064a\u0631\u0627\u062a \u0644\u064a\u0633\u062a \u0623\u0633\u0639\u0627\u0631 \u0645\u062a\u0627\u062c\u0631.",
                  )}
              {missingPrices > 0 && (
                <>
                  {" "}
                  <span>{unpriced.map((item) => item.name).join(", ")}</span>
                </>
              )}
            </p>
          </div>
          <h3 className="font-semibold">{t("Catalog components", "مكونات من الكتالوج")}</h3>
          <div className="grid gap-3">{result.parts.map((p, i) => card(p, "parts", i))}</div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label={t("Add component", "إضافة مكون")}
              value={addKey}
              onChange={(e) => setAddKey(e.target.value)}
              className="rounded-lg border bg-white p-2 text-sm"
            >
              <option value="">{t("Select catalog component", "اختر مكونًا من الكتالوج")}</option>
              {catalog
                .filter((p) => !result.parts.some((x) => x.key === p.key))
                .map((p) => (
                  <option key={p.key} value={p.key}>
                    {ar ? p.nameAr : p.nameEn}
                  </option>
                ))}
            </select>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!addKey}
              onClick={() => {
                const p = catalog.find((x) => x.key === addKey);
                if (p) add(p);
                setAddKey("");
              }}
            >
              <Plus size={14} />
              {t("Add", "إضافة")}
            </Button>
          </div>
          <h3 className="font-semibold">
            {t("Components missing from the catalog", "مكونات غير موجودة في الكتالوج")}
          </h3>
          <div className="grid gap-3">{result.missing.map((p, i) => card(p, "missing", i))}</div>
          {estimateError && (
            <p className="text-sm" role="alert">
              {t(
                "Price estimates are unavailable.",
                "\u062a\u0642\u062f\u064a\u0631\u0627\u062a \u0627\u0644\u0623\u0633\u0639\u0627\u0631 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d\u0629.",
              )}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => setEstimateRetry((n) => n + 1)}
              >
                {t(
                  "Retry",
                  "\u0625\u0639\u0627\u062f\u0629 \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629",
                )}
              </button>
            </p>
          )}
          {result.dropped > 0 && (
            <p className="text-xs">
              {t(
                "Some invalid suggestions were excluded.",
                "تم استبعاد بعض الاقتراحات غير الصالحة.",
              )}
            </p>
          )}
          <p className="font-semibold">
            {t(
              "Combined project cost",
              "\u062a\u0643\u0644\u0641\u0629 \u0627\u0644\u0645\u0634\u0631\u0648\u0639",
            )}
            :{" "}
            {hasVerified || hasEstimates
              ? formatPriceRange(
                  verifiedTotal + estimateTotal.low,
                  verifiedTotal + estimateTotal.high,
                )
              : "--"}
            {missingPrices ? " (incomplete)" : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              "Review your components, then save them to your project.",
              "\u0631\u0627\u062c\u0639 \u0627\u0644\u0645\u0643\u0648\u0646\u0627\u062a \u062b\u0645 \u0627\u062d\u0641\u0638\u0647\u0627 \u0641\u064a \u0645\u0634\u0631\u0648\u0639\u0643.",
            )}
          </p>
          <Button
            onClick={save}
            disabled={
              !projectId ||
              saving ||
              (finance !== undefined && (!finance.data?.budget || finance.data.readOnly)) ||
              !(result.parts.length + result.missing.length)
            }
          >
            {saving
              ? t("Saving…", "جارٍ الحفظ…")
              : t("Save confirmed list to BOM", "حفظ القائمة في مكونات المشروع")}
          </Button>
          {finance?.data && !finance.data.budget && (
            <p className="text-xs">
              Set your project budget and currency below before saving components.
            </p>
          )}
          {finance?.data?.readOnly && <p className="text-xs">This project is read-only.</p>}
          {!projectId && (
            <p className="text-xs">
              {t(
                "A current student project is required to save.",
                "يجب وجود مشروع طالب حالي للحفظ.",
              )}
            </p>
          )}
        </div>
      )}
      {projectId && (
        <section hidden={!!finance} className="mt-6 border-t pt-4">
          <h3 className="font-semibold">{t("Saved project BOM", "مكونات المشروع المحفوظة")}</h3>
          {savedError ? (
            <p role="alert">{savedError}</p>
          ) : saved.length ? (
            <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
              {saved.map((item) => (
                <li key={item.id} className="flex items-center gap-2 rounded-lg border p-2">
                  <span className="flex-1">
                    {item.name}
                    {!item.catalogKey && (
                      <span className="ms-2 text-xs text-muted-foreground">
                        {t("Not linked to a catalog item", "غير مربوط بقطعة من الكتالوج")}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={saving || finance?.data?.readOnly || item.quantity <= 1}
                    aria-label={`${t("Decrease", "\u062a\u0642\u0644\u064a\u0644")} ${item.name}`}
                    onClick={() => editSaved(item, item.quantity - 1)}
                  >
                    -
                  </button>
                  <span>{item.quantity}</span>
                  <button
                    type="button"
                    disabled={saving || finance?.data?.readOnly || item.quantity >= 50}
                    aria-label={`${t("Increase", "\u0632\u064a\u0627\u062f\u0629")} ${item.name}`}
                    onClick={() => editSaved(item, item.quantity + 1)}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    disabled={saving || finance?.data?.readOnly}
                    aria-label={`${t("Remove saved", "\u062d\u0630\u0641 \u0627\u0644\u0645\u062d\u0641\u0648\u0638")} ${item.name}`}
                    onClick={() => editSaved(item, null)}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("No saved components yet.", "لا توجد مكونات محفوظة بعد.")}
            </p>
          )}
        </section>
      )}
      <CatalogPartDialog
        partKey={selected}
        onClose={() => setSelected(null)}
        onLabCatalog={(key) =>
          void navigate({ to: "/lab", search: { add: key, request: Date.now().toString() } })
        }
        onAdd={(item) => {
          const p = catalog.find((x) => x.key === item.key);
          if (p) add(p);
        }}
        onLab={(item) =>
          navigate({ to: "/lab", search: { add: item.model, request: Date.now().toString() } })
        }
      />
    </section>
  );
}
