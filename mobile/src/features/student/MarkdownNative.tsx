import { useMemo, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { AppText } from "@/components";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { kit } from "@/components/MobileKit";
import { safeUrl } from "../../../../shared/learning-hub/lesson-view";
import { CODE_COLORS, highlight, isArabicText, parseMarkdown, type Inline } from "../../../../shared/learning-hub/markdown";

const mono = { fontFamily: "monospace", writingDirection: "ltr", textAlign: "left" } as const;

function InlineText({ inline }: { inline: Inline[] }) {
  return (
    <>
      {inline.map((part, i) => {
        if (part.t === "bold")
          return (
            <AppText key={i} weight="semibold">
              {part.text}
            </AppText>
          );
        if (part.t === "italic")
          return (
            <AppText key={i} style={{ fontStyle: "italic" }}>
              {part.text}
            </AppText>
          );
        if (part.t === "code")
          return (
            <AppText key={i} style={mono}>
              {part.text}
            </AppText>
          );
        if (part.t === "link") {
          const url = safeUrl(part.url);
          return (
            <AppText key={i} tone={url ? "primary" : "default"} onPress={url ? () => void Linking.openURL(url) : undefined}>
              {part.text}
            </AppText>
          );
        }
        return part.text;
      })}
    </>
  );
}

/** Mobile parity for the safe mentor Markdown: same parser as web, rendered with native text and views only. */
export function MarkdownNative({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const rtl = isArabicText(text);
  return (
    <View style={{ gap: 8, direction: rtl ? "rtl" : "ltr" }}>
      {blocks.map((b, i) => {
        if (b.t === "heading")
          return (
            <AppText key={i} weight="semibold" accessibilityRole="header" selectable>
              <InlineText inline={b.inline} />
            </AppText>
          );
        if (b.t === "paragraph" || b.t === "quote")
          return (
            <AppText key={i} selectable tone={b.t === "quote" ? "muted" : "default"}>
              <InlineText inline={b.inline} />
            </AppText>
          );
        if (b.t === "list")
          return (
            <View key={i} style={{ gap: 4 }}>
              {b.items.map((item, j) => (
                <AppText key={j} selectable>
                  {b.ordered ? `${j + 1}. ` : "• "}
                  <InlineText inline={item} />
                </AppText>
              ))}
            </View>
          );
        if (b.t === "table")
          return (
            <ScrollView key={i} horizontal>
              <View>
                {[b.header, ...b.rows].map((row, r) => (
                  <View key={r} style={[kit.row, { flexWrap: "nowrap", borderTopWidth: r ? 1 : 0, borderColor: "#e7ece2", paddingVertical: 4 }]}>
                    {row.map((cell, j) => (
                      <AppText key={j} weight={r === 0 ? "semibold" : undefined} style={{ width: 140 }}>
                        <InlineText inline={cell} />
                      </AppText>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          );
        if (b.t === "code")
          return (
            <ScrollView key={i} horizontal style={[kit.badge, { direction: "ltr" }]}>
              <AppText selectable style={mono}>
                {highlight(b.text, b.lang).map((tok, j) => (
                  <AppText key={j} style={[mono, tok.kind === "plain" ? null : { color: CODE_COLORS[tok.kind] }]}>
                    {tok.text}
                  </AppText>
                ))}
              </AppText>
            </ScrollView>
          );
        return <View key={i} style={{ height: 1, backgroundColor: "#e7ece2" }} />;
      })}
    </View>
  );
}

/** Practice steps from a mentor answer; ticking is local and never changes task status. */
export function MentorChecklistNative({ items, title }: { items: string[]; title: string }) {
  const [done, setDone] = useState<number[]>([]);
  return (
    <View style={{ gap: 6, direction: isArabicText(items.join(" ")) ? "rtl" : "ltr" }}>
      <AppText weight="semibold">{title}</AppText>
      {items.map((item, i) => {
        const on = done.includes(i);
        return (
          <Pressable
            key={i}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => setDone((all) => (on ? all.filter((x) => x !== i) : [...all, i]))}
            style={kit.row}
          >
            <AppText>{on ? "☑" : "☐"}</AppText>
            <AppText style={{ flex: 1 }}>{item}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
