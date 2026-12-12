import { DocumentReviewNative } from "./DocumentReviewNative";
import { resolveSlideFinding } from "../../../../shared/learning-hub/review-location";
import { useScreenScroll } from "@/components/ScreenContainer";
import { reviewScenes } from "../../../../shared/learning-hub/review";
import { SlideReorderStrip } from "./SlideReorderStrip";
import { moveSlideTo } from "../../../../shared/reports/slide-order";
import { SavedProjectDrafts } from "./SavedProjectDrafts";
import {
  applyCompletedTemplate,
  applyBuiltInTemplate,
  newStyledImportedSlide,
} from "../../../../shared/reports/presentation-template";
import { ReportImportNative } from "./ReportImportNative";
import { authClient } from "@/features/auth/client";
import { ReportHistory } from "./ReportHistory";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { Disclosure } from "@/components/Disclosure";
import { MobileModal as Modal } from "@/components/MobileModal";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Image, Platform, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { AppText, Button } from "@/components";
import { Chips, Field, Panel, kit, useCopy } from "@/components/MobileKit";
import { useReportEditorWorkspace } from "./liveProjectReports";
import { useStatusLabel } from "@/features/shared/reportLabels";
import {
  starterDeck,
  newSlide,
  slideTips,
  themes,
  layouts,
  validDeck,
  type Deck,
  type Slide,
} from "@/domain/presentation/presentations";
import { templates } from "@/domain/presentation/presentationTemplates";
import {
  slideScene,
  patchSlideObject,
  type ObjectPatch,
} from "@/domain/presentation/presentationScene";
import type { Report } from "@/domain/workspace";
import DeckEngine from "./DeckEngine";
import type { DeckEngineProps, DeckEngineReply } from "./deckEngineTypes";

export function SlidePage({
  deck,
  index,
  width,
  onSelect,
  onMove,
  selected,
  reviewHighlightId,
}: {
  deck: Deck;
  index: number;
  width: number;
  onSelect?: (id: string) => void;
  onMove?: (id: string, patch: ObjectPatch) => void;
  selected?: string;
  reviewHighlightId?: string | undefined;
}) {
  const scene = slideScene(deck, deck.slides[index], index),
    scale = width / 960;
  const gesture = useRef({ x: 0, y: 0, left: 0, top: 0 });
  return (
    <View
      style={{
        width,
        height: scene.height * scale,
        backgroundColor: scene.background,
        overflow: "hidden",
        borderRadius: 4,
      }}
    >
      {scene.objects.map((o) => (
        <View
          key={o.id}
          onStartShouldSetResponder={() => !!onMove && !o.locked}
          onResponderGrant={(e) => {
            onSelect?.(o.id);
            gesture.current = {
              x: e.nativeEvent.pageX,
              y: e.nativeEvent.pageY,
              left: o.x,
              top: o.y,
            };
          }}
          onResponderMove={(e) =>
            onMove?.(o.id, {
              x: Math.max(
                0,
                Math.min(
                  960 - o.w,
                  gesture.current.left + (e.nativeEvent.pageX - gesture.current.x) / scale,
                ),
              ),
              y: Math.max(
                0,
                Math.min(
                  scene.height - o.h,
                  gesture.current.top + (e.nativeEvent.pageY - gesture.current.y) / scale,
                ),
              ),
            })
          }
          style={{
            position: "absolute",
            left: o.x * scale,
            top: o.y * scale,
            width: o.w * scale,
            height: o.h * scale,
            transform: [{ rotate: `${o.rotation ?? 0}deg` }],
            ...(selected === o.id ? { borderWidth: 1, borderColor: "#5390cb" } : {}),
            ...(reviewHighlightId === o.id ? { borderWidth: 3, borderColor: "#7ca67d" } : {}),
          }}
        >
          {o.kind === "image" ? (
            <Image
              source={{ uri: o.src }}
              resizeMode={o.fit ?? "contain"}
              style={{ width: "100%", height: "100%" }}
            />
          ) : o.kind === "shape" ? (
            <View
              style={{
                width: "100%",
                height: "100%",
                backgroundColor: o.fill ?? "transparent",
                borderRadius:
                  o.geometry === "ellipse" ? (o.w * scale) / 2 : (o.radius ?? 0) * scale,
                borderColor: o.stroke ?? "transparent",
                borderWidth: o.stroke ? Math.max(0.5, scale) : 0,
              }}
            />
          ) : (
            <Text
              allowFontScaling={false}
              style={{
                fontSize: (o.size ?? 24) * scale,
                lineHeight: (o.size ?? 24) * scale * 1.3,
                color: o.color ?? "#243530",
                fontFamily:
                  o.font === "Georgia"
                    ? "Georgia"
                    : o.font === "Courier New"
                      ? "Courier"
                      : "Inter_400Regular",
                fontWeight: o.bold ? "700" : "400",
                textAlign: o.align ?? "left",
                backgroundColor: o.fill ?? "transparent",
              }}
            >
              {o.text}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}
export function PresentationEditor({
  report,
  supervisor = false,
  onClose,
}: {
  report: Report;
  supervisor?: boolean;
  onClose: () => void;
}) {
  const t = useCopy();
  const { scrollToView, getScrollOffset, scrollToOffset } = useScreenScroll();
  const reviewOffset = useRef<number | null>(null);
  const reviewAnchor = useRef<ComponentRef<typeof View>>(null);
  const slideAnchor = useRef<ComponentRef<typeof View>>(null);
  const [reviewSlideTarget, setReviewSlideTarget] = useState<{ index: number; objectId?: string | undefined } | null>(null);
  const statusLabel = useStatusLabel();
  const { state, act } = useReportEditorWorkspace(report.id);
  const project = state.projects.find((p) => p.id === report.projectId)!;
  const [deck, setDeck] = useState<Deck>(() => report.deck ?? starterDeck(project.title)),
    [index, setIndex] = useState(0),
    [object, setObject] = useState("title"),
    [tab, setTab] = useState("Slides"),
    [present, setPresent] = useState(false),
    [notice, setNotice] = useState(""),
    [confirm, setConfirm] = useState(false),
    [feedback, setFeedback] = useState("");
  const [request, setRequest] = useState<DeckEngineProps["request"]>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    // A server restore replaces the externally owned deck; local edits remain event driven.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (report.deck) setDeck(report.deck);
  }, [report.deck]);
  useEffect(() => {
    let active = true;
    const saved = report.deck as any;
    if (saved?.imported?.package && saved.slides?.some((s: any) => s.objects?.length)) return;
    if (!(project as any).readOnly && !saved?.importedSourceId) return;
    // Reflect the asynchronous original-file load, not a derived render calculation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusy(true);
    authClient
      .authorizedRequest<{ base64: string; name: string }>(
        "/projects/" + report.projectId + "/report-sources/PRESENTATION",
      )
      .then((file) => {
        if (active)
          setRequest({
            id: "original-" + Date.now(),
            operation: "import",
            base64: file.base64,
            name: file.name,
          });
      })
      .catch(() => {
        if (active) {
          setBusy(false);
          setNotice("Could not load the original presentation. Reload and retry.");
        }
      });
    return () => {
      active = false;
    };
  }, [report.projectId]);
  const [completedTemplates, setCompletedTemplates] = useState<
    { id: string; name: string; slides: number }[]
  >([]);
  const templateName = useRef<string | null>(null);
  const [sharingRevision, refreshSharedTemplates] = useState(0);
  useEffect(() => {
    let active = true;
    authClient
      .authorizedRequest<typeof completedTemplates>("/report-templates/presentations")
      .then((rows) => {
        if (active) setCompletedTemplates(rows);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [sharingRevision]);
  async function applyCompletedProjectTemplate(item: { id: string; name: string }) {
    if (!editable || busy) return;
    setBusy(true);
    try {
      const file = await authClient.authorizedRequest<{ base64: string; fileName: string }>(
        "/report-templates/presentations/" + item.id,
      );
      templateName.current = item.name;
      setRequest({
        // Event-only request identity; this function is invoked by onPress after the fetch.
        // eslint-disable-next-line react-hooks/purity
        id: "template-" + Date.now(),
        operation: "import",
        base64: file.base64,
        name: file.fileName,
        template: true,
      });
    } catch {
      setBusy(false);
      setNotice("Could not load template. / تعذر تحميل القالب.");
    }
  }
  const [sharing, setSharing] = useState(false),
    [sharingReady, setSharingReady] = useState(false);
  useEffect(() => {
    let active = true;
    if (!supervisor)
      authClient
        .authorizedRequest<{ allowed: boolean }>(
          "/report-templates/presentations/permission/" + report.projectId,
        )
        .then((v) => {
          if (active) {
            setSharing(v.allowed);
            setSharingReady(true);
          }
        })
        .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [report.projectId, supervisor]);
  async function shareDesign(allowed = true) {
    if (!sharingReady) return;
    setSharingReady(false);
    try {
      await authClient.authorizedRequest(
        "/report-templates/presentations/permission/" + report.projectId,
        "PATCH",
        { allowed },
      );
      setSharing(allowed);
      refreshSharedTemplates((n) => n + 1);
    } catch {
      setNotice("Could not save sharing permission. / تعذر حفظ الموافقة.");
    } finally {
      setSharingReady(true);
    }
  }
  const size = useWindowDimensions(),
    width = Math.max(200, size.width - 36);
  const slide = deck.slides[Math.min(index, deck.slides.length - 1)];
  useEffect(() => {
    if (!reviewSlideTarget || index !== reviewSlideTarget.index) return;
    const timer = setTimeout(() => scrollToView(slideAnchor.current), 250);
    const clear = setTimeout(() => setReviewSlideTarget(null), 4250);
    return () => { clearTimeout(timer); clearTimeout(clear); };
  }, [reviewSlideTarget, index, scrollToView]);
  const scene = slideScene(deck, slide, index),
    node = scene.objects.find((o) => o.id === object);
  const editable = !supervisor && !project.readOnly && project.presentationOpen;
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => {
      setBusy(false);
      setRequest(null);
      setNotice(
        t(
          "Presentation processing timed out. Please retry.",
          "انتهت مهلة معالجة العرض. حاول مجددًا.",
        ),
      );
    }, 90000);
    return () => clearTimeout(timer);
  }, [busy, t]);
  function update(patch: Partial<Slide>) {
    setDeck((d) => ({
      ...d,
      slides: d.slides.map((s) => (s.id === slide.id ? { ...s, ...patch } : s)),
    }));
  }
  function patch(id: string, change: ObjectPatch) {
    setDeck((d) => ({
      ...d,
      slides: d.slides.map((s) => (s.id === slide.id ? patchSlideObject(s, id, change) : s)),
    }));
  }
  async function save(bookmark = true) {
    if (!editable) return false;
    if (!validDeck(deck)) {
      setNotice(
        t(
          "Check slide content and object dimensions before saving.",
          "تحقق من محتوى الشريحة وأبعاد العناصر قبل الحفظ.",
        ),
      );
      return false;
    }
    const fields = Object.fromEntries(
      deck.slides.map((s, i) => [`Slide ${i + 1}: ${s.title}`, s.body || s.notes || s.title]),
    );
    const ok = await act({
      type: "report.save",
      autosave: !bookmark,
      id: report.id,
      fields,
      template: deck.template ?? "margin",
      color: deck.accent ?? themes.find((t) => t.id === deck.theme)!.accent,
      deck,
    });
    if (ok) setNotice(t("Presentation draft saved.", "تم حفظ مسودة العرض."));
    return ok;
  }
  function move(delta: number) {
    const a = [...deck.slides],
      next = index + delta;
    if (next < 0 || next >= a.length) return;
    [a[index], a[next]] = [a[next], a[index]];
    setDeck({ ...deck, slides: a });
    setIndex(next);
  }
  async function image() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        base64: true,
        quality: 1,
      });
      if (result.canceled) return;
      const a = result.assets[0];
      if ((a.fileSize ?? 0) > 5 * 1024 * 1024 || !a.base64)
        return setNotice(t("Choose an image under 5 MB.", "اختر صورة بحجم أقل من 5 MB."));
      const src = `data:${a.mimeType ?? "image/jpeg"};base64,${a.base64}`;
      const id = `image-${Date.now()}`;
      update({
        objects: [
          ...(slide.objects ?? []),
          { id, kind: "image", src, x: 260, y: 100, w: 400, h: 280, fit: "contain", z: 20 },
        ],
      });
      setObject(id);
    } catch {
      setNotice(t("Could not add the image.", "تعذرت إضافة الصورة."));
    }
  }
  function addObject(kind: "text" | "shape") {
    const id = `${kind}-${Date.now()}`;
    update({
      objects: [
        ...(slide.objects ?? []),
        {
          id,
          kind,
          x: 100,
          y: 140,
          w: 320,
          h: 100,
          ...(kind === "text"
            ? { text: "Your text", size: 32, color: "#28483e" }
            : { fill: deck.accent ?? "#738e61", geometry: "rect" as const }),
          z: 20,
        },
      ],
    });
    setObject(id);
  }
  async function importPptx() {
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        copyToCacheDirectory: true,
      });
      if (r.canceled) return;
      const asset = r.assets[0];
      if ((asset.size ?? 0) > 100_000_000)
        return setNotice(
          t("Choose a PowerPoint file under 100 MB.", "اختر ملف PowerPoint بحجم أقل من 100 MB."),
        );
      let base64: string;
      if (Platform.OS === "web") {
        const bytes = new Uint8Array(await (await fetch(asset.uri)).arrayBuffer());
        let text = "";
        for (let i = 0; i < bytes.length; i += 16000)
          text += String.fromCharCode(...bytes.subarray(i, i + 16000));
        base64 = btoa(text);
      } else {
        const { File } = await import("expo-file-system");
        base64 = await new File(asset.uri).base64();
      }
      setBusy(true);
      setRequest({ id: String(Date.now()), operation: "import", base64, name: asset.name });
    } catch {
      setNotice(t("Could not read this PowerPoint.", "تعذرت قراءة ملف PowerPoint."));
    }
  }
  async function result(reply: DeckEngineReply) {
    if (reply.type === "ready" || reply.id !== request?.id) return;
    setBusy(false);
    setRequest(null);
    if (reply.type === "error") {
      templateName.current = null;
      return setNotice(reply.message);
    }
    if (reply.deck) {
      if (templateName.current) {
        const name = templateName.current;
        setDeck((current) => applyCompletedTemplate(current, reply.deck!, name));
        templateName.current = null;
      } else setDeck(reply.deck);
      setIndex(0);
      setNotice(
        reply.deck.imported?.warnings.join(" · ") ||
          "PowerPoint imported with its original template.",
      );
      return;
    }
    if (reply.data) {
      try {
        const extension = reply.extension ?? "pptx",
          name = `LabAssist-presentation.${extension}`;
        if (Platform.OS === "web") {
          const a = document.createElement("a");
          a.href = reply.data;
          a.download = name;
          a.click();
        } else {
          const { File, Paths } = await import("expo-file-system"),
            sharing = await import("expo-sharing");
          const file = new File(Paths.cache, name);
          file.write(Uint8Array.from(atob(reply.data.split(",")[1]), (c) => c.charCodeAt(0)));
          if (!(await sharing.isAvailableAsync()))
            throw Error("Sharing is unavailable on this device.");
          await sharing.shareAsync(file.uri);
        }
        setNotice(t("Presentation exported.", "تم تصدير العرض."));
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "Export failed.");
      }
    }
  }
  async function exportFile(operation: "pdf" | "pptx") {
    if (busy) return;
    if (editable && !(await save(false))) return;
    setBusy(true);
    setRequest({ id: String(Date.now()), operation, deck });
  }
  return (
    <View style={kit.stack}>
      <ReportImportNative
        projectId={report.projectId}
        kind="PRESENTATION"
        archived={(project as any).readOnly}
        onSaved={onClose}
      />
      <DeckEngine request={request} onResult={result} />
      {!supervisor && (
        <Button
          title={
            sharing
              ? "Sharing allowed · التصميم مشترك"
              : "Allow reuse of my design · السماح بمشاركة قالبي"
          }
          disabled={!sharingReady}
          onPress={() => void shareDesign()}
        />
      )}
      {sharing && (
        <Button
          title="Stop sharing design"
          variant="ghost"
          onPress={() => void shareDesign(false)}
        />
      )}
      <View style={kit.wrap}>
        <Button
          title={t("Back to reports", "العودة إلى التقارير")}
          variant="ghost"
          size="sm"
          onPress={onClose}
        />
        <Button title={t("Present", "عرض")} size="sm" onPress={() => setPresent(true)} />
        {editable && (
          <Button
            title={t("Save Draft", "حفظ كمسودة")}
            size="sm"
            variant="soft"
            onPress={() => void save()}
          />
        )}
      </View>
      {!supervisor && (
        <SavedProjectDrafts
          reportId={report.id}
          kind="PRESENTATION"
          editable={editable}
          save={save}
          reset={async () => {
            const fresh = {
              ...starterDeck(project.title),
              slides: [{ ...newSlide("cover"), title: project.title }],
            };
            const ok = await act({
              type: "report.save",
              id: report.id,
              fields: {},
              deck: fresh,
              startNew: true,
            });
            if (ok) {
              setDeck(fresh);
              setIndex(0);
            }
            return ok;
          }}
        />
      )}
      <AppText variant="title">{t("Presentation Studio", "استوديو العروض")}</AppText>
      <AppText variant="caption" tone="muted">
        {project.title} · {statusLabel(report.status)} · {deck.slides.length} {t("slides", "شرائح")}
      </AppText>
      <Disclosure title={t("Import & export", "الاستيراد والتصدير")}>
        <View style={kit.wrap}>
          <Button
            title={t("Export PowerPoint", "تصدير PowerPoint")}
            variant="soft"
            size="sm"
            disabled={busy}
            onPress={async () => await exportFile("pptx")}
          />
          <Button
            title={t("Export PDF", "تصدير PDF")}
            variant="soft"
            size="sm"
            disabled={busy}
            onPress={async () => await exportFile("pdf")}
          />
          {editable && (
            <Button
              title={t("Import PowerPoint", "استيراد PowerPoint")}
              variant="ghost"
              size="sm"
              disabled={busy}
              onPress={importPptx}
            />
          )}
        </View>
      </Disclosure>
      {!!notice && (
        <AppText accessibilityRole="alert" tone="primary">
          {notice}
        </AppText>
      )}
      {busy && <AppText>{t("Processing presentation…", "جارٍ معالجة العرض…")}</AppText>}
      <View ref={slideAnchor} collapsable={false}>
        <Button title="Back to AI Review" variant="ghost" onPress={() => reviewOffset.current === null ? scrollToView(reviewAnchor.current) : scrollToOffset(reviewOffset.current)} />
        <SlidePage
          deck={deck}
          index={index}
          width={width}
          reviewHighlightId={reviewSlideTarget?.index === index ? reviewSlideTarget.objectId : undefined}
          {...(editable ? { onSelect: setObject, onMove: patch, selected: object } : {})}
        />
      </View>
      <View style={kit.wrap}>
        <Button
          title={t("Previous", "السابق")}
          size="sm"
          variant="ghost"
          disabled={!index}
          onPress={() => setIndex(index - 1)}
        />
        <AppText>
          {index + 1} / {deck.slides.length}
        </AppText>
        <Button
          title={t("Next", "التالي")}
          size="sm"
          variant="ghost"
          disabled={index === deck.slides.length - 1}
          onPress={() => setIndex(index + 1)}
        />
      </View>
      <ReportHistory
        reportId={report.id}
        editable={editable}
        onRestored={() =>
          setNotice(
            t("Earlier version restored as a new draft.", "تم استرجاع النسخة كمسودة جديدة."),
          )
        }
      />
      <Chips
        value={tab}
        onChange={setTab}
        options={[
          { id: "Slides", label: t("Slides", "الشرائح") },
          { id: "Design", label: t("Design", "التصميم") },
          { id: "Content", label: t("Content", "المحتوى") },
          { id: "Object", label: t("Object", "العنصر") },
          { id: "Tips", label: t("Tips", "نصائح") },
        ]}
      />
      {tab === "Slides" && (
        <Panel title={t("Slides", "الشرائح")}>
          <SlideReorderStrip
            slides={deck.slides}
            selected={index}
            editable={editable}
            onSelect={setIndex}
            onMove={(from, to) => {
              if (!editable) return;
              const next = moveSlideTo(deck.slides, from, to);
              if (next === deck.slides) return;
              const selectedId = slide.id;
              setDeck({ ...deck, slides: next });
              setIndex(next.findIndex((s) => s.id === selectedId));
              setNotice(
                t(
                  `Slide ${from + 1} moved to position ${to + 1}.`,
                  `تم نقل الشريحة ${from + 1} إلى الموضع ${to + 1}.`,
                ),
              );
            }}
            renderSlide={(i) => <SlidePage deck={deck} index={i} width={145} />}
          />
          {editable && (
            <>
              <Chips
                value={slide.layout}
                onChange={(v) => update({ layout: v as Slide["layout"] })}
                options={layouts.map((v) => ({
                  id: v.id,
                  label: t(
                    v.name,
                    (
                      {
                        cover: "الغلاف",
                        bullets: "النقاط الأساسية",
                        split: "صورة وقصة",
                        results: "النتائج",
                        closing: "الخاتمة",
                      } as Record<string, string>
                    )[v.id] ?? v.name,
                  ),
                }))}
              />
              <View style={kit.wrap}>
                <Button
                  title={t("Add slide", "إضافة شريحة")}
                  size="sm"
                  disabled={deck.slides.length >= 40}
                  onPress={() => {
                    setDeck({
                      ...deck,
                      slides: [
                        ...deck.slides,
                        deck.imported
                          ? newStyledImportedSlide(
                              slide.sourcePart
                                ? slide
                                : (deck.slides
                                    .slice(0, index)
                                    .reverse()
                                    .find((s) => s.sourcePart) ?? slide),
                              960,
                              deck.imported.height,
                            )
                          : newSlide(),
                      ],
                    });
                    setIndex(deck.slides.length);
                  }}
                />
                <Button
                  title={t("Duplicate", "تكرار")}
                  variant="soft"
                  size="sm"
                  disabled={deck.slides.length >= 40}
                  onPress={() => {
                    const a = [...deck.slides];
                    a.splice(index + 1, 0, {
                      ...JSON.parse(JSON.stringify(slide)),
                      id: `slide-${Date.now()}`,
                    });
                    setDeck({ ...deck, slides: a });
                    setIndex(index + 1);
                  }}
                />
                <Button
                  title={t("Move up", "تحريك لأعلى")}
                  size="sm"
                  variant="ghost"
                  onPress={() => move(-1)}
                  disabled={!index}
                />
                <Button
                  title={t("Move down", "تحريك لأسفل")}
                  size="sm"
                  variant="ghost"
                  onPress={() => move(1)}
                  disabled={index === deck.slides.length - 1}
                />
                <Button
                  title={t("Delete slide", "حذف الشريحة")}
                  variant="danger"
                  size="sm"
                  disabled={deck.slides.length === 1}
                  onPress={() => {
                    setDeck({ ...deck, slides: deck.slides.filter((_, i) => i !== index) });
                    setIndex(Math.max(0, index - 1));
                  }}
                />
              </View>
            </>
          )}
        </Panel>
      )}
      {tab === "Design" && (
        <Panel title={t("Design library", "مكتبة التصاميم")}>
          {!!completedTemplates.length && (
            <View style={kit.stack}>
              <AppText weight="bold">
                {t("Shared student templates", "قوالب الطلاب المشتركة")}
              </AppText>
              {completedTemplates.map((item) => (
                <Button
                  key={item.id}
                  title={item.name + " · " + item.slides}
                  disabled={!editable || busy}
                  onPress={() => void applyCompletedProjectTemplate(item)}
                />
              ))}
            </View>
          )}
          <AppText variant="caption">
            {t(
              "20 different layouts. Color is a separate choice.",
              "20 تخطيطًا مختلفًا. اللون اختيار منفصل.",
            )}
          </AppText>
          {deck.imported && (
            <AppText>
              {t("Imported template:", "القالب المستورد:")} {deck.imported.name}.{" "}
              {t(
                "Original slide objects remain editable.",
                "تبقى عناصر الشرائح الأصلية قابلة للتعديل.",
              )}
            </AppText>
          )}
          <View style={kit.wrap}>
            {templates.map((v) => (
              <Pressable
                accessibilityRole="button"
                key={v.id}
                onPress={() => editable && setDeck(applyBuiltInTemplate(deck, v.id))}
                style={{
                  width: "47%",
                  padding: 8,
                  borderRadius: 13,
                  backgroundColor: "#fff",
                  borderWidth: 1,
                  borderColor: deck.template === v.id ? "#748c5d" : "#e1e5da",
                }}
              >
                <SlidePage
                  deck={applyBuiltInTemplate(deck, v.id)}
                  index={index}
                  width={Math.max(100, (width - 64) / 2)}
                />
                <AppText variant="caption" weight="bold">
                  {v.name}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {t(
                    v.category,
                    (
                      {
                        Minimal: "بسيط",
                        Editorial: "تحريري",
                        Modern: "حديث",
                        Creative: "إبداعي",
                        Photo: "صور",
                        Formal: "رسمي",
                        Electronics: "إلكترونيات",
                      } as Record<string, string>
                    )[v.category] ?? v.category,
                  )}
                </AppText>
              </Pressable>
            ))}
          </View>

          <Chips
            value={deck.theme}
            onChange={(v) => editable && setDeck({ ...deck, theme: v, accent: undefined })}
            options={themes.map((v) => ({ id: v.id, label: v.name }))}
          />
          <Field
            label={t("Custom accent color", "لون مميز مخصص")}
            editable={editable}
            value={deck.accent ?? themes.find((t) => t.id === deck.theme)!.accent}
            onChangeText={(v) => /^#[0-9a-f]{6}$/i.test(v) && setDeck({ ...deck, accent: v })}
          />
        </Panel>
      )}
      {tab === "Content" && (
        <Panel title={t("Slide content", "محتوى الشريحة")}>
          <Field
            label={t("Slide title", "عنوان الشريحة")}
            editable={editable}
            value={slide.title}
            onChangeText={(v) => update({ title: v })}
            maxLength={110}
          />
          <Field
            label={t("Kicker", "عنوان تمهيدي")}
            editable={editable}
            value={slide.kicker}
            onChangeText={(v) => update({ kicker: v })}
            maxLength={70}
          />
          <Field
            label={t("Slide body", "نص الشريحة")}
            editable={editable}
            value={slide.body}
            onChangeText={(v) => update({ body: v })}
            multiline
            maxLength={1200}
          />
          <Field
            label={t("Caption", "تعليق")}
            editable={editable}
            value={slide.caption}
            onChangeText={(v) => update({ caption: v })}
            maxLength={160}
          />
          <Field
            label={t("Speaker notes", "ملاحظات المتحدث")}
            editable={editable}
            value={slide.notes}
            onChangeText={(v) => update({ notes: v })}
            multiline
            maxLength={3000}
          />
          {editable && (
            <View style={kit.wrap}>
              <Button
                title={t("Add text", "إضافة نص")}
                size="sm"
                variant="soft"
                onPress={() => addObject("text")}
              />
              <Button
                title={t("Add image", "إضافة صورة")}
                size="sm"
                variant="soft"
                onPress={image}
              />
              <Button
                title={t("Add shape", "إضافة شكل")}
                size="sm"
                variant="soft"
                onPress={() => addObject("shape")}
              />
            </View>
          )}
        </Panel>
      )}
      {tab === "Object" && (
        <Panel title={t("Move & resize objects", "تحريك العناصر وتغيير حجمها")}>
          <AppText variant="caption">
            {t(
              "Select an object or drag it on the slide. Position and size are unrestricted by template placeholders.",
              "اختر عنصرًا أو اسحبه على الشريحة. الموضع والحجم غير مقيدين بعناصر القالب.",
            )}
          </AppText>
          <Chips
            value={object}
            onChange={setObject}
            options={scene.objects
              .filter((o) => !o.locked)
              .map((o) => ({ id: o.id, label: o.kind + " · " + (o.text?.slice(0, 18) ?? o.id) }))}
          />
          {node && !node.locked && (
            <>
              {node.kind === "text" && (
                <Field
                  label={t("Object text", "نص العنصر")}
                  value={node.text ?? ""}
                  editable={editable}
                  onChangeText={(v) => patch(node.id, { text: v })}
                  multiline
                />
              )}
              <View style={kit.wrap}>
                {(["x", "y", "w", "h", "size", "rotation"] as const)
                  .filter((k) => node.kind === "text" || k !== "size")
                  .map((k) => (
                    <View key={k} style={{ width: "45%" }}>
                      <Field
                        label={k}
                        value={String(node[k] ?? (k === "size" ? 24 : 0))}
                        keyboardType="numeric"
                        editable={editable}
                        onChangeText={(v) => {
                          const n = Number(v);
                          if (
                            Number.isFinite(n) &&
                            ((k !== "w" && k !== "h" && k !== "size") || n > 0)
                          )
                            patch(node.id, { [k]: n });
                        }}
                      />
                    </View>
                  ))}
              </View>
              {node.kind === "text" && (
                <>
                  <Chips
                    value={node.font ?? "Inter"}
                    onChange={(font) => editable && patch(node.id, { font })}
                    options={["Inter", "Georgia", "Courier New"].map((id) => ({ id, label: id }))}
                  />
                  <Field
                    label={t("Text color (#RRGGBB)", "لون النص (#RRGGBB)")}
                    editable={editable}
                    value={node.color ?? "#243530"}
                    onChangeText={(color) =>
                      /^#[0-9a-f]{6}$/i.test(color) && patch(node.id, { color })
                    }
                  />
                </>
              )}
              {node.kind === "shape" && (
                <Field
                  label={t("Fill color (#RRGGBB)", "لون التعبئة (#RRGGBB)")}
                  editable={editable}
                  value={node.fill ?? "#738e61"}
                  onChangeText={(fill) => /^#[0-9a-f]{6}$/i.test(fill) && patch(node.id, { fill })}
                />
              )}
              {node.kind === "image" && (
                <Chips
                  value={node.fit ?? "contain"}
                  onChange={(fit) =>
                    editable && patch(node.id, { fit: fit as "contain" | "cover" })
                  }
                  options={[
                    { id: "contain", label: "Fit image" },
                    { id: "cover", label: "Fill frame" },
                  ]}
                />
              )}
              {editable && (
                <View style={kit.wrap}>
                  {node.kind === "text" && (
                    <>
                      <Button
                        title={node.bold ? "Bold ✓" : "Bold"}
                        size="sm"
                        variant="soft"
                        onPress={() => patch(node.id, { bold: !node.bold })}
                      />
                      {(["left", "center", "right"] as const).map((align) => (
                        <Button
                          key={align}
                          title={align}
                          size="sm"
                          variant="ghost"
                          onPress={() => patch(node.id, { align })}
                        />
                      ))}
                    </>
                  )}
                  <Button
                    title={t("Bring forward", "إحضار للأمام")}
                    size="sm"
                    variant="ghost"
                    onPress={() => patch(node.id, { z: (node.z ?? 10) + 1 })}
                  />
                  <Button
                    title={t("Send backward", "إرسال للخلف")}
                    size="sm"
                    variant="ghost"
                    onPress={() => patch(node.id, { z: (node.z ?? 10) - 1 })}
                  />
                  <Button
                    title={t("Remove object", "إزالة العنصر")}
                    size="sm"
                    variant="danger"
                    onPress={() =>
                      slide.objects?.some((o) => o.id === node.id)
                        ? update({ objects: slide.objects.filter((o) => o.id !== node.id) })
                        : patch(node.id, { hidden: true })
                    }
                  />
                </View>
              )}
            </>
          )}
        </Panel>
      )}
      {tab === "Tips" && (
        <Panel title={t("Presentation guidance", "إرشادات العرض التقديمي")}>
          {slideTips(slide, deck).map((t) => (
            <View key={t.id} style={{ gap: 5, paddingVertical: 10 }}>
              <AppText weight="bold">{t.title}</AppText>
              <AppText variant="caption" tone="muted">
                {t.detail}
              </AppText>
            </View>
          ))}
        </Panel>
      )}
      {!supervisor && (
        <View ref={reviewAnchor} collapsable={false}>
          <DocumentReviewNative
            projectId={report.projectId}
            kind="PRESENTATION"
            scenes={() => reviewScenes(deck.slides.map((s, i) => slideScene(deck, s, i)))}
            locate={(finding, stale) => { const i = (finding.slideNumber ?? 0) - 1; const slide = deck.slides[i]; const changed = !report.deck || JSON.stringify(deck.slides) !== JSON.stringify(report.deck.slides); const location = resolveSlideFinding(finding, deck.slides, stale || changed, slide ? slideScene(deck, slide, i).objects : []); return location ? `Slide ${location.index + 1}${location.title ? ` · ${location.title}` : ""}` : null; }}
            onNavigate={(finding, stale) => { const i = (finding.slideNumber ?? 0) - 1; const slide = deck.slides[i]; const changed = !report.deck || JSON.stringify(deck.slides) !== JSON.stringify(report.deck.slides); const location = resolveSlideFinding(finding, deck.slides, stale || changed, slide ? slideScene(deck, slide, i).objects : []); if (location) { reviewOffset.current = getScrollOffset(); setIndex(location.index); setReviewSlideTarget(location); } }}
          />
        </View>
      )}
      {editable && (
        <Button
          title={t("Submit presentation", "تسليم العرض التقديمي")}
          onPress={async () => (await save(false)) && setConfirm(true)}
        />
      )}
      {supervisor && !project.readOnly && (
        <Panel title={t("Supervisor feedback", "ملاحظات المشرف")}>
          <Chips
            value={String(index)}
            onChange={(v) => setIndex(Number(v))}
            options={deck.slides.map((s, i) => ({ id: String(i), label: `Slide ${i + 1}` }))}
          />
          <Field
            label={t("Slide feedback", "ملاحظات الشريحة")}
            value={feedback}
            onChangeText={setFeedback}
            multiline
          />
          <Button
            title={t("Send feedback", "إرسال الملاحظات")}
            disabled={!feedback.trim()}
            onPress={async () => {
              if (
                await act({
                  type: "report.review",
                  submissionId: report.history?.at(-1)?.id ?? "",
                  status: "reviewed",
                  id: report.id,
                  body: feedback,
                  section: `Slide ${index + 1}`,
                })
              )
                setFeedback("");
            }}
          />
          {report.feedback.map((f) => (
            <AppText key={f.id}>
              {f.section}: {f.body}
            </AppText>
          ))}
        </Panel>
      )}
      <Modal
        visible={present}
        presentationStyle="fullScreen"
        onRequestClose={() => setPresent(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: "#111a1d", justifyContent: "center" }}>
          <View style={{ alignItems: "center" }}>
            <SlidePage
              deck={deck}
              index={index}
              width={Math.min(size.width, (size.height * 960) / scene.height)}
            />
          </View>
          <View style={[kit.wrap, { justifyContent: "center", padding: 14 }]}>
            <Button
              title={t("Previous", "السابق")}
              variant="soft"
              disabled={!index}
              onPress={() => setIndex(index - 1)}
            />
            <Button
              title={t("Next", "التالي")}
              variant="soft"
              disabled={index === deck.slides.length - 1}
              onPress={() => setIndex(index + 1)}
            />
            <Button
              title={t("Close presentation", "إغلاق العرض")}
              variant="soft"
              onPress={() => setPresent(false)}
            />
          </View>
        </SafeAreaView>
      </Modal>
      <Modal visible={confirm} transparent onRequestClose={() => setConfirm(false)}>
        <View
          style={{ flex: 1, justifyContent: "center", padding: 25, backgroundColor: "#24332488" }}
        >
          <Panel title={t("Submit shared presentation?", "تسليم العرض المشترك؟")}>
            <AppText>
              {t(
                "The saved project presentation will be submitted for supervisor review.",
                "سيُسلّم عرض المشروع المحفوظ لمراجعة المشرف.",
              )}
            </AppText>
            <Button
              title={t("Keep editing", "متابعة التعديل")}
              variant="ghost"
              onPress={() => setConfirm(false)}
            />
            <Button
              title={t("Confirm submission", "تأكيد التسليم")}
              onPress={async () => {
                if (await act({ type: "report.submit", id: report.id })) {
                  setConfirm(false);
                  setNotice(t("Presentation submitted.", "تم تسليم العرض."));
                }
              }}
            />
          </Panel>
        </View>
      </Modal>
    </View>
  );
}
