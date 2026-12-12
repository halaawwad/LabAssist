import { Disclosure } from "@/components/Disclosure";
import { useState } from "react";
import { Linking, View } from "react-native";
import { AppText, Button } from "@/components";
import { Chips, Panel, kit, useCopy, SearchField } from "@/components/MobileKit";
import { useWorkspace } from "@/state/WorkspaceProvider";
import { colors } from "@/theme";
import hardware from "../../../assets/data/hardware.json";
import { LabView } from "./HardwarePanels";
import { LearningWorkspacesPanel } from "./LearningWorkspacesPanel";

export { InventoryPanel as OffersPanel } from "./InventoryPanel";
const lessons = [
  {
    id: "led",
    en: "LED + current-limiting resistor",
    ar: "LED مع مقاومة تحديد تيار",
    models: ["led-red", "resistor-220"],
    key: "led_red",
    result: [
      "A suitable resistor limits LED current. Confirm supply, LED polarity and resistor rating.",
      "تحد المقاومة المناسبة تيار LED. تحقق من التغذية والقطبية وقدرة المقاومة.",
    ],
  },
  {
    id: "light",
    en: "LDR + voltage divider",
    ar: "LDR مع مقسم جهد",
    models: ["ldr-bare", "resistor-10k"],
    key: "ldr",
    result: [
      "Light changes the LDR resistance. The divider produces a varying voltage for a compatible analog input.",
      "يغير الضوء مقاومة LDR، فينتج مقسم الجهد إشارة متغيرة لمدخل Analog مناسب.",
    ],
  },
  {
    id: "button",
    en: "Button + pull-up resistor",
    ar: "زر مع مقاومة Pull-up",
    models: ["push-button", "resistor-10k"],
    key: "push_button",
    result: [
      "The resistor sets a defined idle input state. Pressing the button changes the logic level.",
      "تحدد المقاومة حالة المدخل دون ضغط الزر، ويتغير المستوى المنطقي عند الضغط.",
    ],
  },
];
export function LearningPanel() {
  const { state, actorId, act } = useWorkspace();
  const t = useCopy();
  const [tab, setTab] = useState("lessons");
  const [query, setQuery] = useState("");
  return (
    <View style={kit.stack}>
      <Panel tint={colors.primaryWash}>
        <AppText variant="title">{t("Understand the connection.", "افهم التوصيلة.")}</AppText>
        <AppText tone="muted">
          {t("Small circuits. Clear principles.", "دارات بسيطة، ومبادئ واضحة.")}
        </AppText>
      </Panel>
      <Chips
        value={tab}
        onChange={setTab}
        options={[
          { id: "lessons", label: t("Basics", "الأساسيات") },
          { id: "saved", label: t("Saved", "المحفوظة") },
          { id: "ai", label: t("AI assistant", "مساعد AI") },
          { id: "workspaces", label: t("Workspaces", "مساحات العمل") },
        ]}
      />
      {tab === "workspaces" ? (
        <LearningWorkspacesPanel />
      ) : tab === "ai" ? (
        <Panel>
          <AppText variant="heading">{t("Learning assistant", "مساعد التعلم")}</AppText>
          <AppText>
            {t(
              "The AI service is not connected in this local preview. Saved lessons and original documentation are available now.",
              "خدمة AI غير موصولة في المعاينة المحلية. الدروس المحفوظة والمراجع الأصلية متاحة الآن.",
            )}
          </AppText>
        </Panel>
      ) : (
        <>
          <SearchField
            label={t("Search lessons", "ابحث في الدروس")}
            placeholder={t(
              "Search lessons by topic or part…",
              "ابحث في الدروس بالموضوع أو القطعة…",
            )}
            value={query}
            onChangeText={setQuery}
          />
          {lessons
            .filter(
              (l) =>
                `${l.en} ${l.ar}`.toLowerCase().includes(query.toLowerCase()) &&
                (tab !== "saved" || state.bookmarks.includes(`${actorId}:${l.id}`)),
            )
            .map((l) => {
              const item = hardware.parts.find((p) => p.key === l.key)!;
              return (
                <Panel key={l.id}>
                  <Disclosure title={t(l.en, l.ar)}>
                    <AppText variant="heading">{t(l.en, l.ar)}</AppText>
                    <LabView
                      height={220}
                      nodes={l.models.map((model, i) => ({ model, x: i * 3 - 1.5, z: 0 }))}
                    />
                    <AppText>{t(l.result[0], l.result[1])}</AppText>
                    {item.guide.steps.map((step, i) => (
                      <AppText key={i}>
                        {i + 1}. {step}
                      </AppText>
                    ))}
                    <View style={kit.wrap}>
                      <Button
                        title={
                          state.bookmarks.includes(`${actorId}:${l.id}`)
                            ? t("Unsave", "إزالة الحفظ")
                            : t("Save lesson", "حفظ الدرس")
                        }
                        variant="soft"
                        onPress={async () => await act({ type: "bookmark.toggle", id: l.id })}
                      />
                      <Button
                        title={t("Original reference", "المرجع الأصلي")}
                        variant="ghost"
                        onPress={() =>
                          Linking.openURL(
                            item.guide.source ??
                              item.documents[0]?.url ??
                              "https://docs.arduino.cc/",
                          ).catch(() => {})
                        }
                      />
                    </View>
                  </Disclosure>
                </Panel>
              );
            })}
        </>
      )}
    </View>
  );
}
