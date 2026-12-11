import { useAnalysisPersistence } from "../../../shared/project-work/useAnalysisPersistence";
import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { Image, Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Cpu, History, Info, Minus, Plus, Sparkles, Trash2 } from "lucide-react-native";
import { AppText, Button } from "@/components";
import { IconButton, Panel, SelectField, kit, useCopy } from "@/components/MobileKit";
import { MobileInput as TextInput } from "@/components/MobileInput";
import { MobileModal as Modal } from "@/components/MobileModal";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { LabView } from "@/components/LabView";
import { authClient } from "@/features/auth/client";
import { ApiPartDetails } from "@/features/student/ApiPartDetails";
import { catalogPreviews } from "@/features/student/catalogPreviews";
import { directionStyle, useLanguage } from "@/i18n";
import type { Category, Part as CatalogPart, PartDetail, Variant } from "@/lib/market/client";
import { useMarketClient } from "@/lib/market/session";
import {
  formatPriceRange,
  linePriceCents,
  selectPrice,
  summarizeCost,
  type PriceEstimate,
  type SelectedPrice,
} from "@/lib/market/projectPrices";
import { colors } from "@/theme";
import hardware from "../../assets/data/hardware.json";
import { ApiError } from "../../../shared/auth/session-client";
import { router } from "./router";
import { useProjectWorkspace } from "./StudentReference";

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
type Saved = { id: string; catalogKey: string | null; name: string; quantity: number; revision: number };
type Data = { part: PartDetail; price: SelectedPrice | null; incomplete: boolean };
const localPart = (key: string) => hardware.parts.find((item) => item.key === key);
const clamp = (n: number) => Math.max(1, Math.min(50, Math.round(n) || 1));

/** Mobile counterpart of the Student Web AI project analysis; reuses the same endpoints. */
export function LiveProjectAnalysis() {
  const t = useCopy();
  const { language, ltr } = useLanguage();
  const client = useMarketClient();
  const { project, finance } = useProjectWorkspace();
  const projectId = project?.id;
  const [result, setResult] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalog, setCatalog] = useState<CatalogPart[]>([]),
    [categories, setCategories] = useState<Category[]>([]);
  const [catalogError, setCatalogError] = useState(false),
    [catalogRetry, setCatalogRetry] = useState(0);
  const [addKey, setAddKey] = useState("");
  const [data, setData] = useState<Record<string, Data | null>>({});
  const [storedModels, setStoredModels] = useState<Record<string, NonNullable<PartDetail["generated"]>>>({});
  const [estimates, setEstimates] = useState<Record<string, PriceEstimate>>({});
  const [estimateLoading, setEstimateLoading] = useState(false),
    [estimateError, setEstimateError] = useState(false),
    [estimateRetry, setEstimateRetry] = useState(0);
  const [saved, setSaved] = useState<Saved[]>([]),
    [savedError, setSavedError] = useState(""),
    [savedRevision, setSavedRevision] = useState(0);
  const [resolvingName, setResolvingName] = useState("");
  const [generationStage, setGenerationStage] = useState('queued');
  const analysisFlight = useRef(false);
  const restoredProject = useRef<string | undefined>(undefined);
  const resolveFlight = useRef(false);
  const [resolveError, setResolveError] = useState<{name:string; message:string} | null>(null);
  const [details, setDetails] = useState<string | null>(null),
    [selected, setSelected] = useState<string | null>(null);
  const persistence = useAnalysisPersistence<Analysis, Record<string, Data | null>, Record<string, PriceEstimate>>(authClient, projectId, result ? { result, data, estimates } : null);
  const { description, setDescription } = persistence;
  const restoreAnalysis = (row: (typeof persistence.analyses)[number], updateDraft = true) => {
    const snapshot = persistence.open(row, updateDraft);
    setResult(snapshot.result); setData(snapshot.data); setEstimates(snapshot.estimates);
    // Refresh the catalog model, not the saved prices or analysis, so corrected models replace legacy snapshots.
    for (const item of snapshot.result.parts.filter(item => item.key.startsWith("generated-"))) {
      void client.part(item.key).then(part => { if (part.generated?.id === item.key) setStoredModels(current => ({ ...current, [item.key]: part.generated! })); }).catch(() => {});
    }
    setStoredModels(Object.fromEntries(Object.entries(snapshot.data).flatMap(([key, value]) => value?.part.generated?.id === key ? [[key, value.part.generated]] : [])));
    setEstimateLoading(false); setEstimateError(false);
  };
  useEffect(() => {
    if (projectId && persistence.analyses[0] && restoredProject.current !== projectId) { restoredProject.current = projectId; restoreAnalysis(persistence.analyses[0], false); }
  }, [projectId, persistence.analyses]);
  const readOnly = !!finance.data?.readOnly;
  const name = (p: CatalogPart) => (language === "ar" ? p.nameAr : p.nameEn);

  // The add-component list is only needed once a result exists.
  const hasResult = !!result;
  useEffect(() => {
    if (!hasResult || catalog.length) return;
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
      if (live) setCatalogError(true);
    });
    return () => {
      live = false;
    };
  }, [hasResult, client, catalog.length, catalogRetry]);

  useEffect(() => {
    let live = true;
    if (!projectId) return;
    authClient
      .authorizedRequest<Saved[]>(`/projects/${projectId}/bom`)
      .then((rows) => {
        if (!live) return;
        setSaved(rows);
        setSavedError("");
      })
      .catch(() => live && setSavedError(t("Could not load the project BOM.", "تعذّر تحميل قائمة مواد المشروع.")));
    return () => {
      live = false;
    };
  }, [projectId, savedRevision, finance.data, t]);

  const missingModels = (result?.missing ?? []).flatMap(item => {
    const requested = [item.name, missingLookup(item)].map(value => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase());
    const matches = catalog.filter(part => [part.nameEn, part.nameAr].some(name => requested.includes(name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase())));
    return matches.length === 1 && matches[0]!.key.startsWith("generated-") ? [{ key: matches[0]!.key, name: item.name }] : [];
  });
  const missingModelKeys = JSON.stringify(missingModels);
  useEffect(() => {
    let active = true;
    for (const { key: id, name } of JSON.parse(missingModelKeys) as { key: string; name: string }[]) {
      if (!storedModels[id]) void client.part(id).then(part => { if (active && part.generated?.id === id) setStoredModels(old => ({ ...old, [id]: part.generated! })); }).catch(() => {});
      void authClient.authorizedRequest<{estimate: PriceEstimate | null}>(`/project-analysis/price-estimates/stored?identity=${encodeURIComponent(`catalog:${id}`)}`).then(response => { if (active && response.estimate) setEstimates(old => ({ ...old, [`missing:${name}`]: { ...response.estimate!, id: `missing:${name}` } })); }).catch(() => {});
    }
    return () => { active = false; };
    // The stored definitions are cached for the life of this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
            setStoredModels(old => ({ ...old, [key]: part.generated! }));
            void authClient.authorizedRequest<{estimate: PriceEstimate | null}>(`/project-analysis/price-estimates/stored?identity=${encodeURIComponent(`catalog:${key}`)}`).then(response => { if (live && response.estimate) setEstimates(old => ({...old, [`catalog:${key}`]: response.estimate!})); }).catch(() => {});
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
            outcome.status === "fulfilled" ? [{ comparison: outcome.value, variant: exact[i]! }] : [],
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
    // Price data is fetched once per selected key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, client]);

  const missingNames = result?.missing.map(missingLookup).join("|") ?? "";
  useEffect(() => {
    if (persistence.restored || !result || result.parts.some((p) => !(p.key in data))) return;
    const catalogKeys = result.parts
      .filter((p) => !p.key.startsWith("generated-") && !data[p.key]?.price && !estimates[`catalog:${p.key}`])
      .map((p) => p.key);
    const names = catalogReady ? result.missing.filter((p) => !missingModels.some(match => match.name === p.name) && !estimates[`missing:${missingLookup(p)}`]).map(missingLookup) : [];
    if (!catalogKeys.length && !names.length) return;
    let live = true;
    void Promise.resolve()
      .then(() => {
        if (!live) return null;
        setEstimateLoading(true);
        setEstimateError(false);
        return authClient.authorizedRequest<{ estimates: PriceEstimate[] }>(
          "/project-analysis/price-estimates",
          "POST",
          { catalogKeys, missingNames: names },
        );
      })
      .then((response) => {
        if (!response || !live) return;
        setEstimates((current) => ({
          ...current,
          ...Object.fromEntries(response.estimates.map((item) => [item.id, item])),
        }));
        const received = new Set(response.estimates.map((item) => item.id));
        setEstimateError(
          [...catalogKeys.map((k) => `catalog:${k}`), ...names.map((n) => `missing:${n}`)].some(
            (id) => !received.has(id),
          ),
        );
      })
      .catch(() => live && setEstimateError(true))
      .finally(() => live && setEstimateLoading(false));
    return () => {
      live = false;
    };
    // Only re-request when the requested items change or the student retries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, missingNames, data, estimateRetry, catalogReady, missingModelKeys]);

  async function analyze() {
    if (analysisFlight.current || !description.trim()) return;
    analysisFlight.current = true;
    setLoading(true);
    setError("");
    setNotice("");

    setDetails(null);
    try {
      const original = description.trim();
      if (projectId) {
        const row = await authClient.authorizedRequest<(typeof persistence.analyses)[number] & {reused:boolean}>(`/project-analysis/projects/${projectId}`, "POST", { description: original });
        const snapshot = persistence.adopt(row, row.reused);
        setResult(snapshot.result); setData(snapshot.data); setEstimates(snapshot.estimates); setEstimateError(false);
      } else {
        const analysis = await authClient.authorizedRequest<Analysis>("/project-analysis", "POST", { description: original });
        persistence.setRestored(false); setResult(analysis); setData({}); setEstimates({}); setEstimateError(false);
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 401
          ? t("Please sign in with your student account.", "سجّل الدخول بحساب الطالب.")
          : t("Analysis is unavailable. Please try again.", "التحليل غير متاح حاليًا. حاول مجددًا."),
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
            parts: [...current.parts, { key: part.key, name: name(part), quantity: 1, role: "", reason: "" }],
          }
        : current,
    );
    setNotice("");
  };
  const update = (kind: "parts" | "missing", index: number, quantity: number | null) => {
    setNotice("");
    setResult((current) => {
      if (!current) return current;
      const items = [...current[kind]];
      if (quantity === null) items.splice(index, 1);
      else items[index] = { ...items[index]!, quantity: clamp(quantity) };
      return { ...current, [kind]: items };
    });
  };
  async function save() {
    if (!result || !projectId || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await authClient.authorizedRequest(`/projects/${projectId}/bom/suggestions`, "POST", {
        items: [...result.parts.map(({ key, ...part }) => ({ ...part, catalogKey: key })), ...result.missing],
      });
      setNotice(t("Saved to the project BOM.", "تم الحفظ في قائمة مكونات المشروع."));
      setSavedRevision((v) => v + 1);
      void finance.reload();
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
      await authClient.authorizedRequest(`/projects/${projectId}/bom/${item.id}/suggestion`, "PATCH", {
        expectedRevision: item.revision,
        ...(quantity === null ? { remove: true } : { quantity }),
      });
      void finance.reload();
    } catch {
      setSavedError(t("Could not update the BOM. Reload and try again.", "تعذّر تحديث القائمة. أعد التحميل وحاول مجددًا."));
    } finally {
      setSavedRevision((v) => v + 1);
      setSaving(false);
    }
  }

  const cost = result
    ? summarizeCost(
        result.parts,
        result.missing,
        Object.fromEntries(result.parts.map((p) => [p.key, data[p.key]?.price])),
        estimates,
      )
    : null;
  const localReferenceTotal = result?.parts.reduce((sum, part) => { const price = data[part.key]?.price; return sum + (price?.currency === "ILS" && ["Technolab", "PIC Industrial"].includes(price.source) ? linePriceCents(price.amount, part.quantity) / 100 : 0); }, 0) ?? 0;
  const date = (value: string | null) =>
    value && !Number.isNaN(Date.parse(value))
      ? new Date(value).toLocaleDateString(language === "ar" ? "ar" : "en-GB")
      : t("date unknown", "التاريخ غير معروف");
  const variantName = (price: SelectedPrice) =>
    [price.variant.manufacturer, price.variant.modelNumber, price.variant.packageOrRevision]
      .filter(Boolean)
      .join(" / ") || t("catalog identity", "هوية الكتالوج");
  const textLang = result?.language;

  const card = (part: Part, kind: "parts" | "missing", index: number) => {
    const key = kind === "parts" ? (part as Suggested).key : null;
    const lookup = missingLookup(part), id = key ?? `missing:${lookup}`;
    const local = key ? localPart(key) : undefined, info = key ? data[key] : undefined;
    const category = categories.find(c => c.id === info?.part.categoryId);
    const price = info?.price, estimate = estimates[key ? `catalog:${key}` : `missing:${lookup}`];
    const open = details === id, preview = local ? catalogPreviews[local.model] : undefined;
    const requested = [part.name, lookup].map(value => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase());
    const matches = !key ? catalog.filter(p => [p.nameEn, p.nameAr].some(name => requested.includes(name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()))) : [];
    const definition = storedModels[key ?? (matches.length === 1 && matches[0]!.key.startsWith("generated-") ? matches[0]!.key : "")];
    const total = price ? `${(linePriceCents(price.amount, part.quantity) / 100).toFixed(2)} ${price.currency}` : estimate ? formatPriceRange(linePriceCents(estimate.low, part.quantity) / 100, linePriceCents(estimate.high, part.quantity) / 100) : "--";
    return <View key={id} style={s.card}>
      <View style={s.cardHeader}>
        {(!!key || !!definition) && <View style={s.preview}>{definition ? <View pointerEvents="none" style={s.thumb}><LabView nodes={[{model:definition.id,x:0,z:0}]} generated={[definition]} preview height={64} /></View> : preview ? <Image source={preview} style={s.thumb} resizeMode="contain" accessible={false} /> : <Cpu size={26} color={colors.primary} />}</View>}
        <View style={kit.grow}>
          <AppText weight="bold" language={textLang}>{part.name}</AppText>
          {!!definition && <AppText variant="caption">{t("Approximate model; pinout unverified", "\u0646\u0645\u0648\u0630\u062c \u062a\u0642\u0631\u064a\u0628\u064a \u0648\u0623\u0637\u0631\u0627\u0641 \u063a\u064a\u0631 \u0645\u0624\u0643\u062f\u0629")}</AppText>}
          {price ? <><AppText weight="semibold">{ltr(`${price.amount.toFixed(2)} ${price.currency}`)} / unit</AppText><Pressable accessibilityRole="link" disabled={!price.url} onPress={() => { if (price.url) void Linking.openURL(price.url).catch(() => {}); }}><AppText variant="caption" tone="primary" style={s.link}>{price.source}</AppText></Pressable><AppText variant="caption" tone="muted">{t("Reference price", "\u0633\u0639\u0631 \u0645\u0631\u062c\u0639\u064a")} - {t("Last checked", "\u0622\u062e\u0631 \u062a\u062d\u0642\u0642")}: {date(price.checkedAt)}{price.stale ? ` - ${t("Stale price", "\u0633\u0639\u0631 \u0642\u062f\u064a\u0645")}` : ""}</AppText></> : estimate ? <><AppText weight="semibold" style={{color:colors.warningText}}>{ltr(formatPriceRange(estimate.low,estimate.high))} / unit</AppText><AppText variant="caption" style={{color:colors.warningText}}>{t("Estimated Global Price - AI estimate - unverified", "\u0633\u0639\u0631 \u0639\u0627\u0644\u0645\u064a \u062a\u0642\u062f\u064a\u0631\u064a \u063a\u064a\u0631 \u0645\u0624\u0643\u062f")}</AppText></> : <AppText variant="caption" tone="muted">{estimateLoading || (!!key && info === undefined) ? t("Resolving price...", "\u062c\u0627\u0631\u064d \u062a\u062d\u062f\u064a\u062f \u0627\u0644\u0633\u0639\u0631") : t("Price unavailable", "\u0627\u0644\u0633\u0639\u0631 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d")}</AppText>}
          {info?.incomplete && <AppText variant="caption" style={{color:colors.warningText}}>{t("Some price sources could not be checked", "\u062a\u0639\u0630\u0631 \u062a\u062d\u0642\u0642 \u0628\u0639\u0636 \u0627\u0644\u0645\u0635\u0627\u062f\u0631")}</AppText>}
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{expanded:open}} accessibilityLabel={`${t("Show component details", "\u0639\u0631\u0636 \u0627\u0644\u062a\u0641\u0627\u0635\u064a\u0644")} ${part.name}`} onPress={() => setDetails(open ? null : id)} style={s.infoButton}><Info size={20} color={colors.primary} /></Pressable>
      </View>
      {open && <View style={s.details}>
        <AppText variant="caption">{t("Category", "\u0627\u0644\u0641\u0626\u0629")}: {category ? (language === "ar" ? category.nameAr : category.nameEn) : "Unknown"}</AppText>
        <AppText variant="caption">{t("Role", "\u0627\u0644\u062f\u0648\u0631")}: {part.role || "Unknown"}</AppText>
        <AppText variant="caption">{t("Why", "\u0627\u0644\u0633\u0628\u0628")}: {part.reason || "Unknown"}</AppText>
        <AppText variant="caption">{t("Exact variant", "\u0627\u0644\u0646\u0633\u062e\u0629 \u0627\u0644\u0645\u0637\u0627\u0628\u0642\u0629")}: {price ? variantName(price) : "Unknown"}</AppText>
        {!!part.identity && <AppText variant="caption">{t("Lookup identity", "هوية البحث")}: {part.identity}</AppText>}
        {!!key && <Button size="sm" variant="ghost" title={t("View in Catalog", "\u0639\u0631\u0636 \u0641\u064a \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c")} onPress={() => setSelected(key)} />}
        {!!local && <Button size="sm" variant="ghost" title={t("View in 3D", "\u0639\u0631\u0636 \u062b\u0644\u0627\u062b\u064a")} onPress={() => { if (key) setSelected(key); }} />}
      </View>}
      {!key && <><Button size="sm" variant="soft" title={resolvingName === lookup ? ({'provider-retry-2':'Provider busy; retrying (2 of 3)','provider-retry-3':'Provider busy; retrying (3 of 3)',discovery:'Searching for references',extraction:'Analyzing physical details','production-rendering':'Building 3D model','visual-verification':'Verifying model','interactive-validation':'Checking lab interaction','catalog-persistence':'Saving approved model'} as Record<string,string>)[generationStage] ?? 'Generating component...' : resolveError?.name === lookup ? "Retry" : "Find or generate catalog component"} loading={resolvingName === lookup} disabled={!!resolvingName} onPress={() => {
        if (resolveFlight.current) return; resolveFlight.current = true;
        setResolvingName(lookup); setResolveError(null);
        void client.resolveComponent(lookup,setGenerationStage).then(found => setResult(current => {
          const i = current?.missing.findIndex(p => missingLookup(p) === lookup) ?? -1;
          if (!current || i < 0) return current;
          const latest = current.missing[i]!;
          return {...current, missing: current.missing.filter((_, j) => j !== i), parts: current.parts.some(p => p.key === found.key) ? current.parts : [...current.parts, {...latest, key: found.key}]};
        })).catch(e => setResolveError({name: lookup, message: e instanceof Error ? e.message : "Could not generate this component."})).finally(() => { resolveFlight.current = false; setResolvingName(""); });
      }} />{resolveError?.name === lookup && <AppText tone="danger" accessibilityRole="alert">{resolveError.message}</AppText>}</>}
      <View style={s.qtyRow}>
        <IconButton icon={Minus} label={`${t("Decrease", "\u062a\u0642\u0644\u064a\u0644")} ${part.name}`} disabled={part.quantity <= 1} onPress={() => update(kind,index,part.quantity-1)} />
        <TextInput accessibilityLabel={`${t("Quantity", "\u0627\u0644\u0643\u0645\u064a\u0629")} ${part.name}`} keyboardType="number-pad" value={String(part.quantity)} onChangeText={v => update(kind,index,Number(v.replace(/\D/g,"")))} style={[kit.input,s.qtyInput]} />
        <IconButton icon={Plus} label={`${t("Increase", "\u0632\u064a\u0627\u062f\u0629")} ${part.name}`} disabled={part.quantity >= 50} onPress={() => update(kind,index,part.quantity+1)} />
        <AppText variant="caption" weight="semibold">{ltr(total)}</AppText><View style={{flex:1}} />
        <IconButton icon={Trash2} label={`${t("Remove", "\u062d\u0630\u0641")} ${part.name}`} onPress={() => update(kind,index,null)} />
      </View>
    </View>;
  };

  return (
    <View style={kit.stack}>
      <Panel title={t("AI project analysis", "تحليل المشروع بالذكاء الاصطناعي")}>
        <View style={kit.row}>
          <Sparkles size={18} color={colors.primary} />
          <AppText tone="muted" style={{ flex: 1 }}>
            {t(
              "Describe your idea in Arabic or English to get suggested components and costs.",
              "صف فكرتك بالعربية أو الإنجليزية لتحصل على مكونات وتكلفة مقترحة.",
            )}
          </AppText>
        </View>
        <TextInput
          accessibilityLabel={t("What would you like to build?", "ماذا تريد أن تبني؟")}
          placeholder={t("What would you like to build?", "ماذا تريد أن تبني؟")}
          placeholderTextColor={colors.textMuted}
          multiline
          maxLength={2000}
          value={description}
          onChangeText={setDescription}
          style={[kit.input, { minHeight: 110, textAlignVertical: "top" }]}
        />
        {persistence.draftSaved && <AppText variant="caption" tone="muted">Draft saved automatically</AppText>}
        {!!persistence.persistenceError && <AppText tone="danger" accessibilityRole="alert">{persistence.persistenceError}</AppText>}
        {persistence.canRetrySave && <Button size="sm" variant="ghost" title="Retry saving analysis" onPress={persistence.retrySave} />}
        {persistence.analyses.length > 0 && <View style={{gap: 6}}><AppText weight="semibold">Saved Analyses</AppText>{persistence.analyses.map(row => <Button key={row.id} size="sm" variant="ghost" icon={<History size={15} color={colors.primary} />} title={`${row.title} - ${new Date(row.createdAt).toLocaleDateString()} - ${row.snapshot.result.parts.length + row.snapshot.result.missing.length} components`} onPress={() => restoreAnalysis(row)} />)}</View>}
        <Button
          title={loading ? t("Analyzing…", "جارٍ التحليل…") : t("Suggest components", "اقترح المكونات")}
          loading={loading}
          disabled={!description.trim()}
          onPress={() => void analyze()}
        />
        {!!error && (
          <View style={{ gap: 6 }}>
            <AppText tone="danger" accessibilityRole="alert">
              {error}
            </AppText>
            {!result && !!description.trim() && (
              <Button size="sm" variant="ghost" title={t("Retry", "إعادة المحاولة")} onPress={() => void analyze()} />
            )}
          </View>
        )}
        {!!notice && <AppText accessibilityRole="alert">{notice}</AppText>}
      </Panel>

      {result && (
        <>
          <Panel>
            <AppText tone="muted" language={result.language}>
              {result.summary}
            </AppText>
            {result.dropped > 0 && (
              <AppText variant="caption">
                {t("Some invalid suggestions were excluded.", "تم استبعاد بعض الاقتراحات غير الصالحة.")}
              </AppText>
            )}
          </Panel>
          {cost && (
            <Panel tint={colors.primaryWash} title={t("Combined project cost", "تكلفة المشروع التقديرية")}>
              <AppText>{result.parts.length} {t("catalog components", "\u0645\u0643\u0648\u0646\u0627\u062a \u0641\u064a \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c")} - {result.missing.length} {t("missing from catalog", "\u063a\u064a\u0631 \u0645\u0648\u062c\u0648\u062f\u0629 \u0641\u064a \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c")}</AppText>
              <Button title={t("Copy list", "\u0646\u0633\u062e \u0627\u0644\u0642\u0627\u0626\u0645\u0629")} size="sm" variant="ghost" onPress={() => { void Clipboard.setStringAsync([...result.parts, ...result.missing].map(p => `${p.name} x ${p.quantity}`).join("\n")).then(() => setNotice("List copied.")).catch(() => setError("Could not copy the list.")); }} />
              <AppText variant="title">
                {cost.hasVerified || cost.hasEstimates
                  ? ltr(formatPriceRange(cost.verified + cost.estimateLow, cost.verified + cost.estimateHigh))
                  : "--"}
                {cost.unpriced.length > 0 ? ` (${t("incomplete", "غير مكتمل")})` : ""}
              </AppText>
              <AppText weight="semibold">
                {t("Stored local reference prices", "أسعار مؤكدة")}: {ltr(`${localReferenceTotal.toFixed(2)} ILS`)}
              </AppText>
              {cost.verified !== localReferenceTotal && <AppText>Other reference prices: {ltr(`${(cost.verified - localReferenceTotal).toFixed(2)} ILS`)}</AppText>}
              {Object.entries(cost.other).map(([currency, value]) => (
                <AppText key={currency}>
                  {t("Stored local reference prices", "أسعار مؤكدة")}: {ltr(`${value.toFixed(2)} ${currency}`)}
                </AppText>
              ))}
              <AppText weight="semibold">
                {t("Unverified AI estimates", "تقديرات غير مؤكدة")}:{" "}
                {cost.hasEstimates ? ltr(formatPriceRange(cost.estimateLow, cost.estimateHigh)) : "--"}
              </AppText>
              <AppText variant="caption">
                {cost.unpriced.length
                  ? `${t(
                      `Incomplete: ${cost.unpriced.length} item(s) have no ILS price.`,
                      `المجموع غير مكتمل: ${cost.unpriced.length} عناصر بدون سعر بالشيكل.`,
                    )} ${cost.unpriced.map((item) => item.name).join("، ")}`
                  : t(
                      "Shipping and taxes may be excluded; estimates are not shop prices.",
                      "الأسعار لا تشمل الشحن والضرائب؛ التقديرات ليست أسعار متاجر.",
                    )}
              </AppText>
              {estimateLoading && (
                <AppText variant="caption" tone="muted">
                  {t("Estimating prices…", "جارٍ تقدير الأسعار…")}
                </AppText>
              )}
              {estimateError && !estimateLoading && (
                <View style={{ gap: 6 }}>
                  <AppText accessibilityRole="alert">
                    {t("Price estimates are unavailable.", "تقديرات الأسعار غير متاحة.")}
                  </AppText>
                  <Button
                    size="sm"
                    variant="ghost"
                    title={t("Retry", "إعادة المحاولة")}
                    onPress={() => setEstimateRetry((n) => n + 1)}
                  />
                </View>
              )}
            </Panel>
          )}
          <Panel title={t("Catalog components", "مكونات من الكتالوج")}>
            {!result.parts.length && (
              <AppText tone="muted">{t("No catalog components suggested.", "لم تُقترح مكونات من الكتالوج.")}</AppText>
            )}
            {result.parts.map((p, i) => card(p, "parts", i))}
            {catalogError ? (
              <View style={{ gap: 6 }}>
                <AppText tone="danger">{t("Could not load the catalog.", "تعذّر تحميل الكتالوج.")}</AppText>
                <Button size="sm" variant="ghost" title={t("Retry", "إعادة المحاولة")} onPress={() => {
                    setCatalogError(false);
                    setCatalogRetry((n) => n + 1);
                  }} />
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <SelectField
                  label={t("Add component", "إضافة مكون")}
                  value={addKey}
                  onChange={setAddKey}
                  options={[
                    { id: "", label: catalog.length ? t("Select catalog component", "اختر مكونًا من الكتالوج") : t("Loading catalog…", "جارٍ تحميل الكتالوج…") },
                    ...catalog
                      .filter((p) => !result.parts.some((x) => x.key === p.key))
                      .map((p) => ({ id: p.key, label: name(p) })),
                  ]}
                />
                <Button
                  size="sm"
                  variant="soft"
                  icon={<Plus size={15} color={colors.primary} />}
                  title={t("Add", "إضافة")}
                  disabled={!addKey}
                  onPress={() => {
                    const p = catalog.find((x) => x.key === addKey);
                    if (p) add(p);
                    setAddKey("");
                  }}
                />
              </View>
            )}
          </Panel>
          <Panel title={t("Components missing from the catalog", "مكونات غير موجودة في الكتالوج")}>
            {!result.missing.length && (
              <AppText tone="muted">{t("No missing components.", "لا توجد مكونات ناقصة.")}</AppText>
            )}
            {result.missing.map((p, i) => card(p, "missing", i))}
          </Panel>

          <Panel>
            <AppText weight="semibold">{t("Combined project cost", "\u062a\u0643\u0644\u0641\u0629 \u0627\u0644\u0645\u0634\u0631\u0648\u0639")}: {cost && (cost.hasVerified || cost.hasEstimates) ? ltr(formatPriceRange(cost.verified + cost.estimateLow, cost.verified + cost.estimateHigh)) : "--"}{cost?.unpriced.length ? " (incomplete)" : ""}</AppText>
            <AppText variant="caption" tone="muted">
              {t("Review your components, then save them to your project.", "راجع المكونات ثم احفظها في مشروعك.")}
            </AppText>
            <Button
              title={saving ? t("Saving…", "جارٍ الحفظ…") : t("Save confirmed list to BOM", "حفظ القائمة في مكونات المشروع")}
              loading={saving}
              disabled={!projectId || !finance.data?.budget || readOnly || !(result.parts.length + result.missing.length)}
              onPress={() => void save()}
            />
            {finance.data && !finance.data.budget && (
              <AppText variant="caption">
                {t(
                  "Set your project budget and currency below before saving components.",
                  "حدّد ميزانية المشروع وعملته في الأسفل قبل حفظ المكونات.",
                )}
              </AppText>
            )}
            {readOnly && <AppText variant="caption">{t("This project is read-only.", "هذا المشروع للعرض فقط.")}</AppText>}
            {!projectId && (
              <AppText variant="caption">
                {t("A current student project is required to save.", "يجب وجود مشروع طالب حالي للحفظ.")}
              </AppText>
            )}
          </Panel>
        </>
      )}

      {projectId && (
        <View style={{display:"none"}}><Panel title={t("Saved project BOM", "مكونات المشروع المحفوظة")}>
          {savedError ? (
            <View style={{ gap: 6 }}>
              <AppText accessibilityRole="alert" tone="danger">
                {savedError}
              </AppText>
              <Button size="sm" variant="ghost" title={t("Reload", "إعادة التحميل")} onPress={() => setSavedRevision((v) => v + 1)} />
            </View>
          ) : saved.length ? (
            saved.map((item) => (
              <View key={item.id} style={s.savedRow}>
                <View style={kit.grow}>
                  <AppText weight="semibold">{item.name}</AppText>
                  {!item.catalogKey && (
                    <AppText variant="caption" tone="muted">
                      {t("Not linked to a catalog item", "غير مربوط بقطعة من الكتالوج")}
                    </AppText>
                  )}
                </View>
                <IconButton
                  icon={Minus}
                  label={`${t("Decrease", "تقليل")} ${item.name}`}
                  disabled={saving || readOnly || item.quantity <= 1}
                  onPress={() => void editSaved(item, item.quantity - 1)}
                />
                <AppText weight="semibold">{ltr(item.quantity)}</AppText>
                <IconButton
                  icon={Plus}
                  label={`${t("Increase", "زيادة")} ${item.name}`}
                  disabled={saving || readOnly || item.quantity >= 50}
                  onPress={() => void editSaved(item, item.quantity + 1)}
                />
                <IconButton
                  icon={Trash2}
                  label={`${t("Remove saved", "حذف المحفوظ")} ${item.name}`}
                  disabled={saving || readOnly}
                  onPress={() => void editSaved(item, null)}
                />
              </View>
            ))
          ) : (
            <AppText tone="muted">{t("No saved components yet.", "لا توجد مكونات محفوظة بعد.")}</AppText>
          )}
        </Panel></View>
      )}
      <CatalogPartSheet partKey={selected} onClose={() => setSelected(null)} />
    </View>
  );
}

/** Touch replacement for the web catalog dialog: catalog details, shop prices and the 3D preview. */
function CatalogPartSheet({ partKey, onClose }: { partKey: string | null; onClose: () => void }) {
  const t = useCopy();
  const { dir } = useLanguage();
  const local = partKey ? localPart(partKey) : undefined;
  return (
    <Modal visible={!!partKey} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={[s.sheet, directionStyle(dir)]}>
        <View style={s.sheetHeader}>
          <Button title={t("Back", "رجوع")} variant="soft" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={s.sheetContent}>
          {partKey && <ApiPartDetails key={partKey} partKey={partKey} />}
          {local ? (
            <View style={{ gap: 8 }}>
              <LabView key={local.key} nodes={[{ model: local.model, x: 0, z: 0 }]} height={260} />
              <AppText variant="caption" tone="muted">
                {t(
                  "Drag to orbit · Pinch to zoom. Structural preview; no electrical simulation.",
                  "اسحب للدوران · كبّر بإصبعين. معاينة هيكلية دون محاكاة كهربائية.",
                )}
              </AppText>
              <Button
                title={t("Open 3D Lab", "فتح مختبر 3D")}
                variant="soft"
                fullWidth
                onPress={() => {
                  onClose();
                  router.push("/native/student/lab");
                }}
              />
            </View>
          ) : (
            <AppText>
              {t("No local 3D preview for this component.", "لا توجد معاينة ثلاثية الأبعاد لهذه القطعة.")}
            </AppText>
          )}
          <Button
            title={t("Open component catalog", "فتح كتالوج القطع")}
            variant="ghost"
            onPress={() => {
              onClose();
              router.push("/native/student/catalog");
            }}
          />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  card: {
    gap: 8,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.stroke,
    backgroundColor: colors.surface,
    minWidth: 0,
  },
  infoButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  preview: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: colors.primaryWash,
    alignItems: "center",
    justifyContent: "center",
  },
  thumb: { width: "100%", height: "100%" },
  badge: {
    position: "absolute",
    top: 8,
    start: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: colors.warningSoft,
  },
  link: { textDecorationLine: "underline" },
  details: { gap: 6, padding: 10, borderRadius: 12, backgroundColor: colors.panel },
  qtyRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingTop: 8,
  },
  qtyInput: { width: 48, minHeight: 44, padding: 8, textAlign: "center" },
  savedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  sheet: { flex: 1, backgroundColor: colors.background },
  sheetHeader: { padding: 12 },
  sheetContent: { padding: 16, gap: 16, paddingBottom: 48 },
});
