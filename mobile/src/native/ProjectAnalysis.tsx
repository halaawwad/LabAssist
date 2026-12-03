import { useEffect, useState } from "react";
import { Image, Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Cpu, Info, Minus, Package, Plus, Sparkles, Trash2 } from "lucide-react-native";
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
import type { Category, Part as CatalogPart, Variant } from "@/lib/market/client";
import { useMarketClient } from "@/lib/market/session";
import {
  formatPriceRange,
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

type Part = { name: string; quantity: number; role: string; reason: string };
type Suggested = Part & { key: string };
type Analysis = {
  language: "en" | "ar";
  summary: string;
  parts: Suggested[];
  missing: Part[];
  dropped: number;
};
type Saved = { id: string; catalogKey: string | null; name: string; quantity: number; revision: number };
type Data = { part: CatalogPart; price: SelectedPrice | null; incomplete: boolean };
const localPart = (key: string) => hardware.parts.find((item) => item.key === key);
const clamp = (n: number) => Math.max(1, Math.min(50, Math.round(n) || 1));

/** Mobile counterpart of the Student Web AI project analysis; reuses the same endpoints. */
export function LiveProjectAnalysis() {
  const t = useCopy();
  const { language, ltr } = useLanguage();
  const client = useMarketClient();
  const { project, finance } = useProjectWorkspace();
  const projectId = project?.id;
  const [description, setDescription] = useState("");
  const [result, setResult] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [catalog, setCatalog] = useState<CatalogPart[]>([]),
    [categories, setCategories] = useState<Category[]>([]);
  const [catalogError, setCatalogError] = useState(false),
    [catalogRetry, setCatalogRetry] = useState(0);
  const [addKey, setAddKey] = useState("");
  const [data, setData] = useState<Record<string, Data | null>>({});
  const [estimates, setEstimates] = useState<Record<string, PriceEstimate>>({});
  const [estimateLoading, setEstimateLoading] = useState(false),
    [estimateError, setEstimateError] = useState(false),
    [estimateRetry, setEstimateRetry] = useState(0);
  const [saved, setSaved] = useState<Saved[]>([]),
    [savedError, setSavedError] = useState(""),
    [savedRevision, setSavedRevision] = useState(0);
  const [details, setDetails] = useState<string | null>(null),
    [selected, setSelected] = useState<string | null>(null);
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

  const keys = result?.parts.map((p) => p.key).join("|") ?? "";
  useEffect(() => {
    let live = true;
    for (const key of keys ? keys.split("|") : []) {
      if (key in data) continue;
      void (async () => {
        try {
          const part = await client.part(key);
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

  const missingNames = result?.missing.map((p) => p.name).join("|") ?? "";
  useEffect(() => {
    if (!result || result.parts.some((p) => !(p.key in data))) return;
    const catalogKeys = result.parts
      .filter((p) => !data[p.key]?.price && !estimates[`catalog:${p.key}`])
      .map((p) => p.key);
    const names = result.missing.filter((p) => !estimates[`missing:${p.name}`]).map((p) => p.name);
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
  }, [keys, missingNames, data, estimateRetry]);

  async function analyze() {
    if (loading || !description.trim()) return;
    setLoading(true);
    setError("");
    setNotice("");
    setResult(null);
    setData({});
    setEstimates({});
    setEstimateError(false);
    setDetails(null);
    try {
      setResult(
        await authClient.authorizedRequest<Analysis>("/project-analysis", "POST", {
          description: description.trim(),
        }),
      );
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 401
          ? t("Please sign in with your student account.", "سجّل الدخول بحساب الطالب.")
          : t("Analysis is unavailable. Please try again.", "التحليل غير متاح حاليًا. حاول مجددًا."),
      );
    } finally {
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
    const id = key ?? `missing-${index}`;
    const local = key ? localPart(key) : undefined,
      info = key ? data[key] : undefined;
    const category = categories.find((c) => c.id === info?.part.categoryId);
    const price = info?.price,
      estimate = estimates[key ? `catalog:${key}` : `missing:${part.name}`];
    const open = details === id;
    const preview = local ? catalogPreviews[local.model] : undefined;
    return (
      <View key={id} style={s.card}>
        <View style={s.preview}>
          {preview ? (
            <Image source={preview} style={s.thumb} resizeMode="contain" accessible={false} />
          ) : key ? (
            <Cpu size={40} color={colors.primary} />
          ) : (
            <Package size={40} color={colors.primary} />
          )}
          {!key && (
            <View style={s.badge}>
              <AppText variant="caption" weight="semibold">
                {t("Not in catalog", "غير موجود في الكتالوج")}
              </AppText>
            </View>
          )}
        </View>
        <AppText weight="bold" language={textLang}>
          {part.name}
        </AppText>
        {price ? (
          <View style={{ gap: 2 }}>
            <AppText weight="bold" tone="primary">
              {ltr(`${price.amount.toFixed(2)} ${price.currency}`)}
            </AppText>
            {price.url ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`${t("Open price source", "فتح مصدر السعر")} ${price.source}`}
                onPress={() => void Linking.openURL(price.url!).catch(() => {})}
              >
                <AppText variant="caption" tone="primary" style={s.link}>
                  {price.source}
                </AppText>
              </Pressable>
            ) : (
              <AppText variant="caption">{price.source}</AppText>
            )}
            <AppText variant="caption" tone="muted">
              {variantName(price)}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t("Last checked", "آخر تحقق")}: {date(price.checkedAt)}
              {price.stale ? ` · ${t("Stale price", "سعر قديم")}` : ""}
            </AppText>
          </View>
        ) : estimate ? (
          <View style={{ gap: 2 }}>
            <AppText weight="bold" style={{ color: colors.warningText }}>
              {ltr(formatPriceRange(estimate.low, estimate.high))}
            </AppText>
            <AppText variant="caption" style={{ color: colors.warningText }}>
              {t("AI estimate · unverified", "تقدير بالذكاء الاصطناعي · غير مؤكد")} · {date(estimate.estimatedAt)}
            </AppText>
          </View>
        ) : (
          <AppText variant="caption" tone="muted">
            {estimateLoading || (!!key && info === undefined)
              ? t("Resolving price…", "جارٍ تحديد السعر…")
              : t("Price unavailable", "السعر غير متاح")}
          </AppText>
        )}
        {info?.incomplete && (
          <AppText variant="caption" style={{ color: colors.warningText }}>
            {t("Some price sources could not be checked", "تعذر التحقق من بعض مصادر الأسعار")}
          </AppText>
        )}
        <View style={kit.wrap}>
          <Button
            size="sm"
            variant="ghost"
            icon={<Info size={15} color={colors.primary} />}
            title={open ? t("Hide details", "إخفاء التفاصيل") : t("Details", "التفاصيل")}
            accessibilityState={{ expanded: open }}
            onPress={() => setDetails(open ? null : id)}
          />
          {key && (
            <Button
              size="sm"
              variant="ghost"
              title={t("View in Catalog", "عرض في الكتالوج")}
              onPress={() => setSelected(key)}
            />
          )}
        </View>
        {open && (
          <View style={s.details}>
            {!!category && (
              <AppText variant="caption">
                <AppText variant="caption" weight="bold">{t("Category", "الفئة")}: </AppText>
                {language === "ar" ? category.nameAr : category.nameEn}
              </AppText>
            )}
            {!!part.role && (
              <View>
                <AppText variant="caption" weight="bold">
                  {t("Role", "الدور")}
                </AppText>
                <AppText variant="caption" language={textLang}>
                  {part.role}
                </AppText>
              </View>
            )}
            {!!part.reason && (
              <View>
                <AppText variant="caption" weight="bold">
                  {t("Why", "السبب")}
                </AppText>
                <AppText variant="caption" language={textLang}>
                  {part.reason}
                </AppText>
              </View>
            )}
            {price && (
              <AppText variant="caption">
                <AppText variant="caption" weight="bold">{t("Exact variant", "النسخة المطابقة")}: </AppText>
                {variantName(price)}
              </AppText>
            )}
            {!part.role && !part.reason && !category && !price && (
              <AppText variant="caption" tone="muted">
                {t("No extra details.", "لا توجد تفاصيل إضافية.")}
              </AppText>
            )}
          </View>
        )}
        <View style={s.qtyRow}>
          <AppText variant="caption">{t("Qty", "الكمية")}</AppText>
          <IconButton
            icon={Minus}
            label={`${t("Decrease", "تقليل")} ${part.name}`}
            disabled={part.quantity <= 1}
            onPress={() => update(kind, index, part.quantity - 1)}
          />
          <TextInput
            accessibilityLabel={`${t("Quantity", "الكمية")} ${part.name}`}
            keyboardType="number-pad"
            value={String(part.quantity)}
            onChangeText={(v) => update(kind, index, Number(v.replace(/\D/g, "")))}
            style={[kit.input, s.qtyInput]}
          />
          <IconButton
            icon={Plus}
            label={`${t("Increase", "زيادة")} ${part.name}`}
            disabled={part.quantity >= 50}
            onPress={() => update(kind, index, part.quantity + 1)}
          />
          <View style={{ flex: 1 }} />
          <IconButton
            icon={Trash2}
            label={`${t("Remove", "حذف")} ${part.name}`}
            onPress={() => update(kind, index, null)}
          />
        </View>
      </View>
    );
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
          {cost && (
            <Panel tint={colors.primaryWash} title={t("Combined project cost", "تكلفة المشروع التقديرية")}>
              <AppText variant="title">
                {cost.hasVerified || cost.hasEstimates
                  ? ltr(formatPriceRange(cost.verified + cost.estimateLow, cost.verified + cost.estimateHigh))
                  : "--"}
                {cost.unpriced.length > 0 ? ` (${t("incomplete", "غير مكتمل")})` : ""}
              </AppText>
              <AppText weight="semibold">
                {t("Verified prices", "أسعار مؤكدة")}: {ltr(`${cost.verified.toFixed(2)} ILS`)}
              </AppText>
              {Object.entries(cost.other).map(([currency, value]) => (
                <AppText key={currency}>
                  {t("Verified prices", "أسعار مؤكدة")}: {ltr(`${value.toFixed(2)} ${currency}`)}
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
          <Panel>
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
        <Panel title={t("Saved project BOM", "مكونات المشروع المحفوظة")}>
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
        </Panel>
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
  preview: {
    height: 150,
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
    gap: 8,
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingTop: 8,
  },
  qtyInput: { width: 64, minHeight: 44, padding: 8, textAlign: "center" },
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
