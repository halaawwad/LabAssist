/**
 * Minimal, safe Markdown for AI mentor answers: parsed into data and rendered with React elements on web and
 * mobile. No HTML is ever interpreted; unknown syntax stays plain text.
 */
export type Inline =
  | { t: "text"; text: string }
  | { t: "bold"; text: string }
  | { t: "italic"; text: string }
  | { t: "code"; text: string }
  | { t: "link"; text: string; url: string };
export type MdBlock =
  | { t: "heading"; level: 1 | 2 | 3 | 4; inline: Inline[] }
  | { t: "paragraph"; inline: Inline[] }
  | { t: "quote"; inline: Inline[] }
  | { t: "list"; ordered: boolean; items: Inline[][] }
  | { t: "table"; header: Inline[][]; rows: Inline[][][] }
  | { t: "code"; lang: string; text: string }
  | { t: "rule" };

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(\[[^\]\n]+\]\([^)\s]+\))/g;
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: "text", text: text.slice(last, at) });
    const raw = m[0];
    if (m[1]) out.push({ t: "code", text: raw.slice(1, -1) });
    else if (m[2]) out.push({ t: "bold", text: raw.slice(2, -2) });
    else if (m[3]) out.push({ t: "italic", text: raw.slice(1, -1) });
    else {
      const [, label = "", url = ""] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw) ?? [];
      // Only http(s) links are kept as links; anything else is shown as its text.
      out.push(
        /^https?:\/\//i.test(url) ? { t: "link", text: label, url } : { t: "text", text: label },
      );
    }
    last = at + raw.length;
  }
  if (last < text.length) out.push({ t: "text", text: text.slice(last) });
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => parseInline(c.trim()));
const LIST = /^\s*(?:([-*•+])|(\d{1,3})[.)])\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function parseMarkdown(source: string): MdBlock[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = /^\s*```\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      blocks.push({ t: "code", lang: (fence[1] ?? "").toLowerCase(), text: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({
        t: "heading",
        level: heading[1]!.length as 1 | 2 | 3 | 4,
        inline: parseInline(heading[2]!.replace(/\s*#+\s*$/, "")),
      });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ t: "rule" });
      i++;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]!)) {
      const header = cells(line);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim())
        rows.push(cells(lines[i++]!).slice(0, header.length));
      blocks.push({ t: "table", header, rows });
      continue;
    }
    const item = LIST.exec(line);
    if (item) {
      const ordered = !!item[2];
      const items: Inline[][] = [];
      while (i < lines.length) {
        const m = LIST.exec(lines[i]!);
        if (m && !!m[2] === ordered) items.push(parseInline(m[3]!));
        else if (lines[i]!.trim() && /^\s{2,}/.test(lines[i]!) && items.length)
          items[items.length - 1]!.push({ t: "text", text: " " + lines[i]!.trim() });
        else break;
        i++;
      }
      blocks.push({ t: "list", ordered, items });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i]!))
        quote.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      blocks.push({ t: "quote", inline: parseInline(quote.join("\n")) });
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^\s*(```|#{1,4}\s|>)/.test(lines[i]!) &&
      !LIST.exec(lines[i]!) &&
      !(lines[i]!.includes("|") && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]!))
    )
      para.push(lines[i++]!.trim());
    blocks.push({ t: "paragraph", inline: parseInline(para.join("\n")) });
  }
  return blocks;
}

export type CodeToken = {
  text: string;
  kind: "plain" | "keyword" | "string" | "comment" | "number" | "preprocessor";
};
const C_WORDS =
  "auto bool break case char const continue default do double else enum extern float for if inline int long return short signed sizeof static struct switch typedef uint8_t uint16_t uint32_t int16_t int32_t unsigned void volatile while class public private true false nullptr new delete byte String HIGH LOW INPUT OUTPUT INPUT_PULLUP";
const PY_WORDS =
  "and as assert break class continue def del elif else except False finally for from if import in is lambda None not or pass raise return True try while with yield";
const tokenRule = (python: boolean) =>
  new RegExp(
    [
      python ? "(#[^\\n]*)" : "(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)",
      "(\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*')",
      python ? "((?!x)x)" : "(^[ \\t]*#[^\\n]*)",
      "\\b(0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?)\\b",
      `\\b(${(python ? PY_WORDS : C_WORDS).split(" ").join("|")})\\b`,
    ].join("|"),
    "gm",
  );
/** Lightweight syntax highlighting for Arduino/C/C++ and (Micro)Python; other languages stay plain. */
export function highlight(code: string, lang: string): CodeToken[] {
  const python = /^(py|python|micropython)$/.test(lang);
  if (!python && lang && !/^(c|cpp|c\+\+|arduino|ino|h|hpp|cc)$/.test(lang))
    return [{ text: code, kind: "plain" }];
  const out: CodeToken[] = [];
  let last = 0;
  for (const m of code.matchAll(tokenRule(python))) {
    const at = m.index ?? 0;
    if (at > last) out.push({ text: code.slice(last, at), kind: "plain" });
    const kind: CodeToken["kind"] = m[1]
      ? "comment"
      : m[2]
        ? "string"
        : m[3]
          ? "preprocessor"
          : m[4]
            ? "number"
            : "keyword";
    out.push({ text: m[0], kind });
    last = at + m[0].length;
  }
  if (last < code.length) out.push({ text: code.slice(last), kind: "plain" });
  return out;
}
export const CODE_COLORS: Record<CodeToken["kind"], string> = {
  plain: "#1f2937",
  keyword: "#7c3aed",
  string: "#b45309",
  comment: "#6b7280",
  number: "#0f766e",
  preprocessor: "#be185d",
};
export const inlineText = (inline: Inline[]) => inline.map((i) => i.text).join("");
export const isArabicText = (text: string) => /\p{Script=Arabic}/u.test(text);
