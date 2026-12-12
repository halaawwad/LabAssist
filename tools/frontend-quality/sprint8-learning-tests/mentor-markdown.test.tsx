import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { highlight, parseInline, parseMarkdown } from "../../../shared/learning-hub/markdown";
import { MarkdownText, MentorChecklist } from "../../../frontend/student/src/components/MarkdownText";

/** AI mentor answers: safe Markdown (no HTML execution), highlighted code, mixed RTL/LTR, interactive checklist. */
afterEach(cleanup);

const answer = [
  "### الفكرة الأساسية",
  "مقاومة السحب (**pull-up resistor**) تثبّت إشارة `GPIO` عند `HIGH`.",
  "",
  "- الخطوة الأولى",
  "- الخطوة الثانية",
  "",
  "1. وصّل VCC",
  "2. وصّل GND",
  "",
  "| Pin | الوظيفة |",
  "|---|---|",
  "| VCC | تغذية |",
  "| SIG | إشارة |",
  "",
  "```cpp",
  "void setup() {",
  "  pinMode(BUTTON_PIN, INPUT_PULLUP); // input",
  "}",
  "```",
  "<script>alert(1)</script> [docs](javascript:alert(1)) [ok](https://docs.example.org/a)",
].join("\n");

describe("safe Markdown parsing", () => {
  it("parses headings, lists, tables, code and inline marks into data", () => {
    const blocks = parseMarkdown(answer);
    expect(blocks.map((b) => b.t)).toEqual(["heading", "paragraph", "list", "list", "table", "code", "paragraph"]);
    expect(blocks[5]).toMatchObject({ t: "code", lang: "cpp", text: "void setup() {\n  pinMode(BUTTON_PIN, INPUT_PULLUP); // input\n}" });
    expect(parseInline("a **b** *c* `d` [e](ftp://x)")).toEqual([
      { t: "text", text: "a " },
      { t: "bold", text: "b" },
      { t: "text", text: " " },
      { t: "italic", text: "c" },
      { t: "text", text: " " },
      { t: "code", text: "d" },
      { t: "text", text: " " },
      { t: "text", text: "e" },
    ]);
    expect(parseMarkdown("plain line\nsecond line")).toEqual([{ t: "paragraph", inline: [{ t: "text", text: "plain line\nsecond line" }] }]);
    expect(parseMarkdown("---")).toEqual([{ t: "rule" }]);
  });

  it("highlights Arduino/C and Python code and leaves other languages plain", () => {
    const kinds = (code: string, lang: string) => highlight(code, lang).filter((t) => t.kind !== "plain").map((t) => `${t.kind}:${t.text}`);
    expect(kinds('#include <Wire.h>\nint x = 5; // note\nString s = "hi";', "cpp")).toEqual([
      "preprocessor:#include <Wire.h>",
      "keyword:int",
      "number:5",
      "comment:// note",
      "keyword:String",
      'string:"hi"',
    ]);
    expect(kinds("def f():\n    return 1  # one", "python")).toEqual(["keyword:def", "keyword:return", "number:1", "comment:# one"]);
    expect(highlight("SELECT 1", "sql")).toEqual([{ text: "SELECT 1", kind: "plain" }]);
  });
});

describe("mentor answer rendering (web)", () => {
  it("renders structure instead of raw markers, keeps code left-to-right and never executes HTML", () => {
    const { container } = render(<MarkdownText text={answer} />);
    expect(container.firstElementChild).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("heading", { name: "الفكرة الأساسية" })).toBeInTheDocument();
    expect(screen.getByText("pull-up resistor").tagName).toBe("STRONG");
    expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "الوظيفة" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "SIG" })).toBeInTheDocument();
    const pre = container.querySelector("pre")!;
    expect(pre).toHaveAttribute("dir", "ltr");
    expect(pre.textContent).toContain("  pinMode(BUTTON_PIN, INPUT_PULLUP);");
    expect([...pre.querySelectorAll("span")].some((s) => s.textContent === "void" && s.getAttribute("style"))).toBe(true);
    expect(container.textContent).not.toMatch(/###|\*\*|```/);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(screen.queryByRole("link", { name: "docs" })).toBeNull();
    expect(screen.getByRole("link", { name: "ok" })).toHaveAttribute("href", "https://docs.example.org/a");
  });

  it("renders English-only answers with automatic direction", () => {
    const { container } = render(<MarkdownText text={"Use **INPUT_PULLUP**."} />);
    expect(container.firstElementChild).toHaveAttribute("dir", "auto");
  });

  it("offers a tickable practice checklist", () => {
    render(<MentorChecklist items={["افصل الطاقة", "وصّل GND"]} title="Practice checklist" />);
    const box = screen.getByRole("checkbox", { name: "وصّل GND" });
    fireEvent.click(box);
    expect(box).toBeChecked();
    expect(screen.getByRole("group", { name: "Practice checklist" })).toHaveAttribute("dir", "rtl");
  });
});
