import { useProjectWorkspace } from "@/native/StudentReference";
import { MobileInput as TextInput } from "@/components/MobileInput";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { MobileModal as Modal } from "@/components/MobileModal";
import { useState } from "react";
import { Image, Keyboard, Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  CircuitBoard,
  ExternalLink,
  Search,
  X,
  Zap,
} from "lucide-react-native";
import { AppText, Button } from "@/components";
import { LabView } from "@/components/LabView";
import { useCopy } from "@/components/MobileKit";
import { directionStyle, useLanguage } from "@/i18n";
import { projectFor } from "@/domain/workspace";
import { router } from "@/native/router";
import { useWorkspace } from "@/state/WorkspaceProvider";
import { colors, fontStyle } from "@/theme";
import hardware from "../../../assets/data/hardware.json";
import { catalogPreviews } from "./catalogPreviews";
import { useMarketClient } from "@/lib/market/session";
import { useDebouncedValue, usePagedResource } from "@/lib/market/useMarketData";
import { MarketState, More } from "./MarketState";
import { ApiPartDetails } from "./ApiPartDetails";
import { CatalogPrice } from "./CatalogPrice";

type Component = (typeof hardware.parts)[number];
const categoryNames = [
  "Control Boards",
  "Sensors",
  "Motors & Actuators",
  "Displays",
  "Electronic Parts",
  "Power Drivers",
  "Wireless",
  "Modules",
];
// The host already scrolls vertically. Keep one vertical scroll owner, with only
// lightweight images in this bounded 43-part grid (no nested virtualized list).
export function CatalogPanel() {
  const t = useCopy();
  const { language, dir, isRTL } = useLanguage();
  const { state, actorId, act, storageError } = useWorkspace();
  const project = projectFor(state, actorId);
  const workspace = useProjectWorkspace();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [voltage, setVoltage] = useState("all");
  const [selected, setSelected] = useState<Component | null>(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [unknownKey, setUnknownKey] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [generationStage, setGenerationStage] = useState('queued');
  // The search the API confirmed as exactly one existing part (unified identity registry).
  const [exact, setExact] = useState<{ search: string; key: string | null }>({ search: "", key: null });
  const client = useMarketClient();
  const searchValue = useDebouncedValue(search.trim());
  const categories = usePagedResource("categories", (cursor, signal) =>
    client.categories({ limit: 100, cursor }, signal),
    client,
  );
  const parts = usePagedResource(`${searchValue}|${category}`, (cursor, signal) =>
    client.parts(
      {
        limit: 24,
        cursor,
        search: searchValue || undefined,
        category: category === "all" ? undefined : category,
      },
      signal,
    ).then((page) => {
      if (!cursor) setExact({ search: searchValue, key: page.exactMatch ?? null });
      return page;
    }),
    client,
  );
  const items = [...new Map(parts.items.map((part) => [part.key, part])).values()].filter(
    (part) => voltage === "all" || part.typicalSupplyVoltage === Number(voltage),
  );
  const label = (value: string) =>
    language === "ar" ? value : (categoryNames[hardware.categories.indexOf(value)] ?? value);
  const supply = (part: Component) =>
    part.voltage ? `${part.voltage} V` : t("Circuit dependent", "حسب الدارة");
  const reset = () => {
    setSearch("");
    setCategory("all");
    setVoltage("all");
  };
  const close = () => setSelected(null);
  const add = async () => {
    if (!selected) return;
    if (workspace.liveMode) {
      if (!workspace.finance.data?.budget) {setFailed(true);setNotice(t("Set the project budget in My Project → Components first.","حدّد ميزانية المشروع من مشروعي ← المكونات أولاً."));return;}
      const ok = await workspace.finance.save("bom","POST",{name:selected.name,catalogKey:selected.key,quantityRequired:1,estimatedUnitPrice:null,notes:"Catalog component: "+selected.key});
      setFailed(!ok);setNotice(ok?t("Added to the shared project BOM.","أُضيفت القطعة لقائمة مواد الفريق."):t("Could not add the part. Retry.","تعذّرت الإضافة، حاول مجدداً."));return;
    }
    if (!project) return;
    const ok = await act({
      type: "part.add",
      projectId: project.id,
      name: selected.name,
      quantity: 1,
      unitPrice: 0,
    });
    setFailed(!ok);
    setNotice(
      ok
        ? t(
            "Added to project parts. Set an estimated price in Parts.",
            "أُضيفت لقطع المشروع. يمكنك تحديد السعر التقديري من شاشة القطع.",
          )
        : t(
            "Could not add this component. Check project permissions and try again.",
            "تعذرت إضافة القطعة. تحقق من صلاحيات المشروع وحاول مجدداً.",
          ),
    );
  };
  const openLab = () => {
    close();
    router.push("/native/student/lab");
  };
  return (
    <View style={[s.stack, directionStyle(dir)]}>
      <View style={s.search}>
        <Search size={21} color={colors.primary} />
        <TextInput
          accessibilityLabel={t(
            "Search components in English or Arabic",
            "ابحث عن المكونات بالعربية أو الإنجليزية",
          )}
          placeholder={t("Search components…", "ابحث عن قطعة…")}
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          onSubmitEditing={Keyboard.dismiss}
          style={[
            s.searchInput,
            fontStyle(language, "body"),
            { textAlign: isRTL ? "right" : "left", writingDirection: dir },
          ]}
        />
        {!!search && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Clear search", "مسح البحث")}
            onPress={() => setSearch("")}
            style={s.iconButton}
          >
            <X size={18} color={colors.primary} />
          </Pressable>
        )}
      </View>

      {searchValue.length >= 2 && !(exact.search === searchValue && !!exact.key && items.some((part) => part.key === exact.key)) && <Button title={requesting ? ({queued:'Waiting to start',configuration:'Preparing',discovery:'Searching for references',extraction:'Analyzing physical details','provider-retry-2':'Provider busy; retrying (2 of 3)','provider-retry-3':'Provider busy; retrying (3 of 3)','production-rendering':'Building the 3D model','visual-verification':'Verifying visual accuracy','interactive-validation':'Checking lab interaction','catalog-persistence':'Finalizing component'} as Record<string,string>)[generationStage] ?? t('Processing…','جارٍ المعالجة…') : t("Find or generate exact component", "البحث عن القطعة أو إنشاؤها")} disabled={requesting} variant="ghost" onPress={() => {
        setRequesting(true); setNotice("");
        void client.resolveComponent(searchValue,setGenerationStage).then(result => { parts.retry(); setUnknownKey(result.key); }).catch(error => { setFailed(true); setNotice(error instanceof Error ? error.message : "Could not request component."); }).finally(() => setRequesting(false));
      }} />}

      <ScrollView
        key={dir}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={s.filterScroll}
        contentContainerStyle={s.filterRow}
      >
        {["all", ...categories.items.map((c) => c.id)].map((value) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: category === value }}
            onPress={() => setCategory(value)}
            style={({ pressed }) => [
              s.chip,
              category === value && s.activeChip,
              pressed && s.pressed,
            ]}
          >
            <AppText
              variant="caption"
              weight="semibold"
              tone={category === value ? "inverse" : "default"}
            >
              {value === "all" ? t("All components", "كل القطع") : label(value)}
            </AppText>
          </Pressable>
        ))}
      </ScrollView>
      <View style={s.stackSmall}>
        <AppText variant="caption" tone="muted">
          {t("Typical supply", "جهد التغذية المعتاد")}
        </AppText>
        <View style={s.wrap}>
          {["all", "3.3", "5", "12"].map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: voltage === value }}
              onPress={() => setVoltage(value)}
              style={({ pressed }) => [
                s.voltageChip,
                voltage === value && s.voltageActive,
                pressed && s.pressed,
              ]}
            >
              <AppText
                variant="caption"
                tone="primary"
                weight={voltage === value ? "bold" : "regular"}
                language={value === "all" ? language : "en"}
              >
                {value === "all" ? t("Any voltage", "كل الجهود") : `${value} V`}
              </AppText>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={[s.row, s.results]}>
        <AppText variant="caption" tone="muted" style={s.grow} accessibilityLiveRegion="polite">
          {t(
            `${items.length} components loaded`,
            `${items.length} من ${hardware.parts.length} قطعة`,
          )}
        </AppText>
        {(search || category !== "all" || voltage !== "all") && (
          <Pressable accessibilityRole="button" onPress={reset} style={s.clear}>
            <AppText variant="caption" tone="primary" weight="semibold">
              {t("Reset", "إعادة ضبط")}
            </AppText>
          </Pressable>
        )}
      </View>
      <MarketState
        status={categories.status}
        message={categories.message}
        retry={categories.retry}
      />
      <More
        next={categories.nextCursor}
        loading={categories.loadingMore}
        error={categories.moreError}
        load={categories.loadMore}
      />
      <MarketState status={parts.status} message={parts.message} retry={parts.retry} />
      {voltage !== "all" && (
        <AppText variant="caption">
          {t("Voltage filter applies to loaded parts.", "تصفية الجهد للقطع المحملة فقط.")}
        </AppText>
      )}
      <View style={s.grid}>
        {items.map((part) => {
          const local = hardware.parts.find((item) => item.key === part.key);
          return (
            <Pressable
              key={part.key}
              accessibilityRole="button"
              accessibilityLabel={`${language === "ar" ? part.nameAr : part.nameEn}, ${t("View details", "عرض التفاصيل")}`}
              onPress={() => {
                Keyboard.dismiss();
                setNotice("");
                setFailed(false);
                if (local) setSelected(local);
                else setUnknownKey(part.key);
              }}
              style={({ pressed }) => [s.card, pressed && s.pressed]}
            >
              <View style={[s.preview, { backgroundColor: colors.primaryWash }]}>
                {local && catalogPreviews[local.model] ? (
                  <Image
                    source={catalogPreviews[local.model]}
                    style={s.thumbnail}
                    resizeMode="contain"
                    accessible={false}
                  />
                ) : (
                  <CircuitBoard size={42} color={colors.primary} />
                )}
                {!local && part.key.startsWith("generated-") && (
                  <AppText variant="caption" tone="primary">
                    {t("Stored 3D model", "نموذج ثلاثي الأبعاد محفوظ")}
                  </AppText>
                )}
              </View>
              <View style={s.cardBody}>
                <AppText variant="caption" tone="primary">
                  {language === "ar"
                    ? categories.items.find((c) => c.id === part.categoryId)?.nameAr
                    : categories.items.find((c) => c.id === part.categoryId)?.nameEn}
                </AppText>
                <AppText weight="semibold" style={s.name}>
                  {language === "ar" ? part.nameAr : part.nameEn}
                </AppText>
                <View style={s.meta}>
                  <Zap size={12} color={colors.primary} />
                  <AppText variant="caption" tone="muted">
                    {part.typicalSupplyVoltage == null
                      ? t("Unknown", "غير معروف")
                      : `${part.typicalSupplyVoltage} V`}
                  </AppText>
                </View>
                <AppText variant="caption" tone="primary">
                  {t("Explore", "استكشف")}
                </AppText>
              </View>
            </Pressable>
          );
        })}
      </View>
      {parts.status === "ready" && !items.length && (
        <View style={s.empty}>
          <AppText>{t("No matching components", "لا توجد قطع مطابقة")}</AppText>
          <Button
            title={t("Reset filters", "إعادة ضبط التصنيفات")}
            variant="soft"
            onPress={reset}
          />
        </View>
      )}
      <More
        next={parts.nextCursor}
        loading={parts.loadingMore}
        error={parts.moreError}
        load={parts.loadMore}
      />
      <Modal
        visible={!!unknownKey}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setUnknownKey(null)}
      >
        <SafeAreaView style={[s.detailRoot, directionStyle(dir)]}>
          <View style={s.detailHeader}>
            <Button title={t("Back", "رجوع")} variant="soft" onPress={() => setUnknownKey(null)} />
          </View>
          <ScrollView contentContainerStyle={s.detailContent}>
            {unknownKey && <><ApiPartDetails key={unknownKey} partKey={unknownKey} /><Button title={t("Add to shared BOM", "إضافة لقائمة المشروع")} disabled={!workspace.finance.data?.budget} onPress={() => {
              void client.part(unknownKey).then(part => workspace.finance.save("bom", "POST", { catalogKey: part.key, name: part.nameEn, quantityRequired: 1, estimatedUnitPrice: null, notes: "Catalog component: " + part.key })).then(ok => { setFailed(!ok); setNotice(ok ? t("Added to the shared project BOM.", "أضيفت القطعة لقائمة المشروع.") : t("Could not add component.", "تعذرت إضافة القطعة.")); if (ok) setUnknownKey(null); }).catch(() => { setFailed(true); setNotice(t("Could not add component.", "????? ????? ??????.")); });
            }} />{unknownKey.startsWith("generated-") && <Button title={t("Open in 3D Lab", "فتح في مختبر 3D")} variant="soft" onPress={() => {
              const key = unknownKey;
              setUnknownKey(null);
              router.push(`/native/student/lab?add=${encodeURIComponent(key)}`);
            }} />}</>}
            {!unknownKey?.startsWith("generated-") && <AppText>
              {t(
                "No local preview or wiring sheet for this exact key.",
                "لا توجد معاينة أو ورقة توصيل محلية لهذا المفتاح.",
              )}
            </AppText>}
          </ScrollView>
        </SafeAreaView>
      </Modal>
      <Modal
        visible={!!selected}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={close}
      >
        {selected && (
          <SafeAreaView style={[s.detailRoot, directionStyle(dir)]}>
            <View style={s.detailHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Back to components", "العودة إلى القطع")}
                onPress={close}
                style={s.iconButton}
              >
                {isRTL ? (
                  <ArrowRight color={colors.primary} />
                ) : (
                  <ArrowLeft color={colors.primary} />
                )}
              </Pressable>
              <View style={s.grow}>
                <AppText variant="caption" tone="muted">
                  {t("COMPONENT LIBRARY", "مكتبة المكونات")}
                </AppText>
                <AppText weight="semibold">{t("Component details", "تفاصيل القطعة")}</AppText>
              </View>
            </View>
            <ScrollView
              automaticallyAdjustKeyboardInsets
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={s.detailContent}
            >
              <ApiPartDetails key={selected.key} partKey={selected.key} />
              <AppText variant="caption">
                {t(
                  "Local reference content below; check the original datasheet and pinout. Functional grouping does not indicate physical pin placement.",
                  "المحتوى التالي مرجع محلي؛ راجع نشرة البيانات ومخطط الأطراف الأصلي. التجميع الوظيفي لا يحدد مواقع الأطراف الفعلية.",
                )}
              </AppText>
              <View style={s.stackSmall}>
                <AppText variant="caption" tone="primary" weight="semibold">
                  {label(selected.category)}
                </AppText>
                <AppText variant="title">
                  {language === "ar" ? selected.arabic : selected.name}
                </AppText>
                <AppText language={language === "ar" ? "en" : "ar"} tone="muted">
                  {language === "ar" ? selected.name : selected.arabic}
                </AppText>
              </View>
              <View style={s.stackSmall}>
                <LabView
                  key={selected.key}
                  nodes={[{ model: selected.model, x: 0, z: 0 }]}
                  height={260}
                />
                <CatalogPrice key={selected.key} partKey={selected.key} />
                <AppText variant="caption" tone="muted">
                  {t(
                    "Drag to orbit · Pinch to zoom. Structural preview; no electrical simulation.",
                    "اسحب للدوران · كبّر بإصبعين. معاينة هيكلية دون محاكاة كهربائية.",
                  )}
                </AppText>
                <Button
                  title={t("Open 3D Lab", "فتح مختبر 3D")}
                  variant="soft"
                  onPress={openLab}
                  fullWidth
                />
              </View>
              <View style={s.section}>
                <AppText variant="heading">{t("Specifications", "المواصفات")}</AppText>
                <View style={s.specGrid}>
                  {[
                    [t("Typical supply", "جهد التغذية"), supply(selected)],
                    [t("Pin count", "عدد الأطراف"), String(selected.def.pins.length)],
                    [
                      t("Current estimate", "التيار التقديري"),
                      selected.def.draw
                        ? `${selected.def.draw} mA`
                        : t("Load dependent", "حسب الحمل"),
                    ],
                    [
                      t("Logic voltage", "جهد الإشارة"),
                      selected.def.logic
                        ? `${selected.def.logic} V`
                        : t("Circuit dependent", "حسب الدارة"),
                    ],
                  ].map(([name, value]) => (
                    <View key={name} style={s.spec}>
                      <AppText variant="caption" tone="muted">
                        {name}
                      </AppText>
                      <AppText
                        weight="semibold"
                        language={/^\d/.test(value) ? "en" : language}
                        style={{ textAlign: isRTL ? "right" : "left" }}
                      >
                        {value}
                      </AppText>
                    </View>
                  ))}
                </View>
                <AppText variant="caption" language="en" tone="muted">
                  {selected.key}
                </AppText>
                {language === "ar" && <AppText language="ar">{selected.description}</AppText>}
              </View>
              <View style={s.section}>
                <AppText variant="heading">{t("Pin connections", "الأطراف والتوصيلات")}</AppText>
                {selected.def.pins.map((pin, index) => (
                  <View key={`${pin.name}-${index}`} style={s.pinRow}>
                    <View style={s.pinBadge}>
                      <AppText language="en" variant="caption" weight="bold" tone="primary">
                        {pin.name}
                      </AppText>
                    </View>
                    <View style={s.grow}>
                      <AppText variant="caption" language="en">
                        {pin.kind} · {pin.dir}
                        {"voltage" in pin ? ` · ${pin.voltage} V` : ""}
                      </AppText>
                      {"functions" in pin && !!pin.functions && (
                        <AppText variant="caption" language="en" tone="muted">
                          {String(pin.functions)}
                        </AppText>
                      )}
                    </View>
                  </View>
                ))}
              </View>
              <View style={s.section}>
                <AppText variant="heading">{t("Usage guide", "دليل الاستخدام")}</AppText>
                {language === "ar" && (
                  <AppText variant="caption" tone="muted">
                    {t("", "دليل المصدر متاح بالإنجليزية.")}
                  </AppText>
                )}
                <AppText language="en">{selected.guide.intro}</AppText>
                {selected.guide.steps.map((step, index) => (
                  <View key={index} style={s.step}>
                    <View style={s.stepNumber}>
                      <AppText variant="caption" tone="primary" weight="bold">
                        {index + 1}
                      </AppText>
                    </View>
                    <AppText language="en" style={s.grow}>
                      {step}
                    </AppText>
                  </View>
                ))}
                <View style={s.note}>
                  <AppText language="en" variant="caption">
                    {selected.guide.check}
                  </AppText>
                </View>
              </View>
              <View style={s.section}>
                <AppText variant="heading">{t("Compatibility notes", "ملاحظات التوافق")}</AppText>
                <AppText variant="caption">
                  {t(
                    "Connect a common ground and match signal voltage to your controller. Motors and relays need suitable drivers. Supply and logic voltage can differ; check the board variant before wiring.",
                    "وصّل أرضياً مشتركاً وطابق جهد الإشارة مع المتحكم. تحتاج المحركات والمرحلات إلى دارات قيادة مناسبة. قد يختلف جهد التغذية عن جهد الإشارة؛ تحقق من نسخة اللوحة قبل التوصيل.",
                  )}
                </AppText>
                {["raspberry_pi_4", "water_pump_5v"].includes(selected.key) && (
                  <AppText variant="caption">
                    {t(
                      `The preview uses the ${selected.def.name} model as a visual reference. Its lab specifications differ from this entry.`,
                      `تستخدم المعاينة نموذج ${selected.def.name} كمرجع بصري. تختلف مواصفاته في المختبر عن هذه القطعة.`,
                    )}
                  </AppText>
                )}
              </View>
              <View style={s.section}>
                <AppText variant="heading">
                  {t("Official documentation", "المراجع الرسمية")}
                </AppText>
                {selected.documents.map((doc) => (
                  <Pressable
                    key={doc.url}
                    accessibilityRole="link"
                    accessibilityLabel={`${doc.publisher}: ${doc.title}`}
                    onPress={() =>
                      Linking.openURL(doc.url).catch(() => {
                        setFailed(true);
                        setNotice(t("Could not open the documentation.", "تعذر فتح المرجع."));
                      })
                    }
                    style={({ pressed }) => [s.document, pressed && s.pressed]}
                  >
                    <ExternalLink size={19} color={colors.primary} />
                    <View style={s.grow}>
                      <AppText language="en" weight="semibold">
                        {doc.publisher}
                      </AppText>
                      <AppText language="en" variant="caption" tone="muted">
                        {doc.title}
                      </AppText>
                    </View>
                    <ChevronRight
                      size={16}
                      color={colors.primary}
                      style={isRTL ? { transform: [{ rotate: "180deg" }] } : undefined}
                    />
                  </Pressable>
                ))}
              </View>
            </ScrollView>
            <View style={s.actionBar}>
              {!!notice && (
                <AppText
                  variant="caption"
                  tone={failed ? "danger" : "primary"}
                  accessibilityLiveRegion="polite"
                >
                  {notice}
                </AppText>
              )}
              {storageError && (
                <AppText variant="caption" tone="danger">
                  {t(
                    "Changes could not be saved to this device.",
                    "تعذر حفظ التغييرات على هذا الجهاز.",
                  )}
                </AppText>
              )}
              {(workspace.liveMode ? !!workspace.project : !!project) ? (
                <Button
                  title={t("Add to project BOM", "إضافة إلى قطع المشروع")}
                  onPress={add}
                  fullWidth
                />
              ) : (
                <AppText variant="caption" tone="muted">
                  {t(
                    "Your department head must assign your project before adding parts.",
                    "يجب أن يربطك رئيس القسم بمشروع قبل إضافة القطع.",
                  )}
                </AppText>
              )}
            </View>
          </SafeAreaView>
        )}
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 16, minWidth: 0, width: "100%" },
  stackSmall: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1, minWidth: 0 },
  intro: {
    gap: 12,
    padding: 18,
    borderRadius: 24,
    backgroundColor: colors.panelStrong,
    borderWidth: 1,
    borderColor: colors.stroke,
  },
  libraryIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: colors.primaryPale,
    alignItems: "center",
    justifyContent: "center",
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 54,
    paddingStart: 16,
    paddingEnd: 4,
    gap: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.softButtonBorder,
    backgroundColor: colors.panelStrong,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 50, paddingVertical: 10, color: colors.text },
  iconButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  filterScroll: { flexGrow: 0, width: "100%" },
  filterRow: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  chip: {
    minHeight: 46,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.softButtonBorder,
    backgroundColor: colors.panelStrong,
  },
  activeChip: { backgroundColor: colors.primary, borderColor: colors.primary },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  voltageChip: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.panel,
  },
  voltageActive: { backgroundColor: colors.primaryPale, borderColor: colors.primarySoft },
  results: { minHeight: 44 },
  clear: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  card: {
    width: "48%",
    minWidth: 0,
    borderRadius: 22,
    backgroundColor: colors.panelStrong,
    borderWidth: 1,
    borderColor: colors.stroke,
    overflow: "hidden",
  },
  preview: {
    height: 116,
    margin: 8,
    marginBottom: 0,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbnail: { width: "100%", height: "100%" },
  cardBody: { padding: 12, gap: 8, flex: 1 },
  category: { fontSize: 11, lineHeight: 19 },
  name: { fontSize: 14, lineHeight: 23 },
  cardSpecs: { gap: 5, marginTop: "auto", paddingTop: 4 },
  meta: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 11, lineHeight: 18, flexShrink: 1 },
  cardFooter: {
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingTop: 10,
    marginTop: 4,
    minHeight: 38,
  },
  pressed: { opacity: 0.7 },
  empty: {
    padding: 24,
    gap: 16,
    alignItems: "center",
    borderRadius: 22,
    backgroundColor: colors.panelStrong,
  },
  detailRoot: { flex: 1, backgroundColor: colors.background },
  detailHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    backgroundColor: colors.panelStrong,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  detailContent: {
    padding: 18,
    gap: 22,
    paddingBottom: 28,
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
  },
  section: {
    padding: 16,
    gap: 14,
    backgroundColor: colors.panelStrong,
    borderWidth: 1,
    borderColor: colors.stroke,
    borderRadius: 22,
  },
  specGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 16 },
  spec: { width: "48%", minWidth: 0, gap: 4 },
  pinRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  pinBadge: {
    maxWidth: "45%",
    minWidth: 56,
    padding: 8,
    borderRadius: 10,
    backgroundColor: colors.primaryWash,
  },
  step: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  stepNumber: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: colors.primaryPale,
  },
  note: { padding: 12, borderRadius: 12, backgroundColor: colors.primaryWash },
  document: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
  },
  actionBar: {
    gap: 8,
    padding: 16,
    borderTopWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.panelStrong,
  },
});
