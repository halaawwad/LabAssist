import { it, expect } from "vitest";
import {
  applyCompletedTemplate,
  applyBuiltInTemplate,
  blankTemplateSlide,
  newStyledImportedSlide,
} from "../../../shared/reports/presentation-template";
it("keeps current writing and images, uses source geometry, and never copies source content", () => {
  const current: any = {
    title: "CropBot",
    slides: [
      { id: "a", title: "Our title", body: "Our results", image: "ours", notes: "Our notes" },
    ],
  };
  const source: any = {
    title: "ShopMate",
    imported: { package: "UEs=", height: 540 },
    slides: [
      {
        sourcePart: "ppt/slides/slide1.xml",
        objects: [
          { id: "t", kind: "text", text: "Private student", size: 40, x: 10, y: 20, w: 500, h: 60 },
          { id: "b", kind: "text", text: "Private body", size: 20, x: 10, y: 90, w: 500, h: 300 },
          { id: "p", kind: "image", src: "private" },
          { id: "s", kind: "shape", fill: "#ff0000" },
        ],
      },
    ],
  };
  const result = applyCompletedTemplate(current, source, "ShopMate");
  expect(JSON.stringify(result)).not.toContain("Private");
  expect(JSON.stringify(result)).not.toContain('"src":"private"');
  expect(result.slides[0].objects.some((o: any) => o.text === "Our results")).toBe(true);
  expect(result.slides[0].objects.some((o: any) => o.src === "ours")).toBe(true);
  expect(result.slides[0].notes).toBe("Our notes");
  expect(current.slides[0].title).toBe("Our title");
});
it("handles picture-only layouts with editable title and body placeholders", () => {
  const result = applyCompletedTemplate(
    { title: "New", slides: [{ title: "A", body: "B" }] } as any,
    { title: "Old", slides: [{ objects: [] }] } as any,
    "Template",
  );
  expect(result.slides[0].objects.map((o: any) => o.text)).toEqual(["A", "B"]);
  expect(() =>
    applyCompletedTemplate(
      { title: "a", slides: [] } as any,
      { title: "b", slides: [] } as any,
      "x",
    ),
  ).toThrow();
});

it("reuses layouts across slides and preserves imported canvas text and photos", () => {
  const current: any = {
    title: "New",
    slides: [
      {
        id: "1",
        title: "Title",
        objects: [
          { kind: "text", text: "Title" },
          { kind: "text", text: "Detail" },
          { kind: "text", text: "" },
          { kind: "image", src: "ours" },
        ],
      },
      { id: "2", title: "Next", body: "Next body" },
    ],
  };
  const source: any = {
    title: "Old",
    imported: { name: "Blank", package: "UEs=" },
    slides: [
      {
        objects: [
          { kind: "text", size: 10, w: 20, h: 10 },
          { kind: "text", size: 40, w: 40, h: 10 },
          { kind: "text", w: 50, h: 40 },
          { kind: "text", size: 12, w: 10, h: 10 },
          { kind: "shape", fill: "#fff" },
        ],
      },
    ],
  };
  const result = applyCompletedTemplate(current, source, "Design");
  expect(result.slides).toHaveLength(2);
  expect(result.slides[0].objects.some((o: any) => o.text === "Detail")).toBe(true);
  expect(result.slides[0].objects.some((o: any) => o.src === "ours")).toBe(true);
  expect(result.slides[1].objects.some((o: any) => o.text === "Next body")).toBe(true);
});
it("supports absent object lists and missing text size defaults", () => {
  const current: any = { title: "New", slides: [{ id: "1", title: "Title" }] };
  const source: any = {
    title: "Old",
    slides: [
      {
        objects: [
          { kind: "text", w: 10, h: 20 },
          { kind: "text", w: 20, h: 20 },
        ],
      },
    ],
  };
  expect(
    applyCompletedTemplate(current, source, "Design").slides[0].objects.some(
      (o: any) => o.text === "",
    ),
  ).toBe(true);
  expect(
    applyCompletedTemplate(current, { title: "Old", slides: [{}] } as any, "Design").slides[0]
      .objects,
  ).toHaveLength(2);
});

it("keeps every source layout and creates a blank matching slide without changing its design", () => {
  const source: any = {
    title: "Original",
    imported: { template: true, package: "UEs=" },
    slides: [
      {
        id: "s1",
        layout: "cover",
        title: "",
        body: "",
        kicker: "",
        caption: "",
        notes: "",
        background: "#123456",
        sourcePart: "ppt/slides/slide1.xml",
        objects: [
          {
            id: "text",
            kind: "text",
            text: "",
            x: 20,
            y: 30,
            w: 400,
            h: 80,
            font: "Georgia",
            size: 44,
            color: "#ff0000",
          },
          { id: "shape", kind: "shape", x: 0, y: 0, w: 100, h: 100, fill: "#112233", locked: true },
        ],
      },
      {
        id: "s2",
        layout: "bullets",
        title: "",
        body: "",
        kicker: "",
        caption: "",
        notes: "",
        objects: [],
      },
    ],
  };
  const current: any = {
    title: "Current",
    slides: [
      {
        id: "c1",
        layout: "cover",
        title: "Our title",
        body: "Our content",
        kicker: "",
        caption: "",
        notes: "",
      },
    ],
  };
  const applied = applyCompletedTemplate(current, source, "Original");
  expect(applied.slides).toHaveLength(2);
  expect(applied.slides[0].objects[0]).toMatchObject({
    font: "Georgia",
    size: 44,
    color: "#ff0000",
    text: "Our title",
  });
  const blank = blankTemplateSlide(applied.slides[0]);
  expect(blank.id).not.toBe(applied.slides[0].id);
  expect(blank.background).toBe("#123456");
  expect(blank.sourcePart).toBe("ppt/slides/slide1.xml");
  expect(blank.objects[0]).toMatchObject({ text: "", font: "Georgia", size: 44, x: 20, y: 30 });
  expect(blank.objects[1]).toMatchObject({ fill: "#112233", locked: true });
  expect(applied.slides[0].objects[0].text).toBe("Our title");
});

it("switches imported designs repeatedly without losing any user text, photos or notes", () => {
  const original: any = {
    title: "Project",
    imported: { width: 1920, height: 1080, package: "source" },
    slides: [
      {
        id: "s",
        title: "Title",
        body: "Writing",
        notes: "Speaker notes",
        objects: [
          { kind: "text", text: "Title" },
          { kind: "text", text: "More detail" },
          { kind: "text", text: "" },
          { kind: "shape" },
          { kind: "image", src: "photo1", x: 200, y: 100, w: 400, h: 200, source: {} },
          { kind: "image", src: "photo2", x: 800, y: 100, w: 400, h: 200 },
        ],
      },
    ],
  };
  const next = applyBuiltInTemplate(original, "minimal");
  expect(next.imported).toBeUndefined();
  expect(next.slides[0].body).toBe("Writing\nMore detail");
  expect(next.slides[0].objects).toEqual([
    expect.objectContaining({ src: "photo1", x: 100, y: 50, w: 200, h: 100, source: undefined }),
    expect.objectContaining({ src: "photo2" }),
  ]);
  expect(next.slides[0].notes).toBe("Speaker notes");
  expect(original.imported.package).toBe("source");
  expect(applyBuiltInTemplate(next, "formal")).toEqual({ ...next, template: "formal" });
});
it("handles empty source slides and uses source text for untitled slides", () => {
  const result: any = applyBuiltInTemplate(
    {
      imported: {},
      slides: [
        {},
        {
          objects: [
            { kind: "text", text: "Heading" },
            { kind: "text", text: "Details" },
          ],
        },
      ],
    },
    "formal",
  );
  expect(result.slides[0].title).toBe("");
  expect(result.slides[0].body).toBe("");
  expect(result.slides[1].title).toBe("Heading");
  expect(result.slides[1].body).toBe("Details");
});

it("new imported slides keep source geometry, fonts, contrast and decoration while clearing old content", () => {
  const source: any = {
    id: "s",
    title: "Private title",
    body: "Private text",
    kicker: "K",
    caption: "C",
    notes: "Private notes",
    background: "#0c2030",
    sourcePart: "ppt/slides/slide1.xml",
    objects: [
      { id: "decor", kind: "shape", fill: "#ffba00", x: 800, y: 0, w: 160, h: 100 },
      {
        id: "title",
        kind: "text",
        text: "Private title",
        color: "#ffffff",
        font: "Georgia",
        size: 36,
        x: 80,
        y: 70,
        w: 650,
        h: 80,
      },
      {
        id: "body",
        kind: "text",
        text: "Private body",
        color: "#ffdd22",
        font: "Georgia",
        size: 22,
        x: 90,
        y: 200,
        w: 700,
        h: 250,
      },
      { id: "photo", kind: "image", src: "private" },
    ],
  };
  const result = newStyledImportedSlide(source);
  expect(result.objects).toHaveLength(3);
  expect(result.sourcePart).toBe(source.sourcePart);
  expect(result.objects[1]).toMatchObject({
    text: "Your next idea",
    color: "#ffffff",
    font: "Georgia",
    x: 80,
    y: 70,
    w: 650,
    h: 80,
  });
  expect(result.objects[2]).toMatchObject({
    text: "Add your key points here.",
    color: "#ffdd22",
    x: 90,
    y: 200,
  });
  expect(JSON.stringify(result)).not.toContain("Private");
  expect(source.objects[1].text).toBe("Private title");
});
it.each(["#102030", "#ffffff", "transparent"])(
  "picture-only layouts get readable title and body on %s",
  (background) => {
    const result: any = newStyledImportedSlide(
      {
        id: "s",
        title: "",
        body: "",
        kicker: "",
        caption: "",
        notes: "",
        background,
        objects: [],
      } as any,
      1200,
      675,
    );
    expect(result.objects).toHaveLength(2);
    expect(result.objects[0].w).toBe(960);
    expect(result.objects[1].y).toBe(283.5);
    expect(result.objects[0].color).toBe(background === "#102030" ? "#ffffff" : "#183042");
  },
);
it("one text slot keeps its style and gets a matching body placeholder", () => {
  const result: any = newStyledImportedSlide({
    id: "s",
    title: "",
    body: "",
    kicker: "",
    caption: "",
    notes: "",
    objects: [
      { kind: "text", w: 600, h: 80, font: "Georgia", size: 40, color: "#fff" },
      { kind: "text", hidden: true, w: 600, h: 80 },
    ],
  } as any);
  expect(result.objects.at(-1)).toMatchObject({
    font: "Georgia",
    color: "#fff",
    text: "Add your key points here.",
  });
});
it("preserves body plus additional canvas writing through repeated template changes without resurrecting removed objects", () => {
  const current: any = {
    title: "Our project",
    imported: { package: "ours", width: 960, height: 540 },
    slides: [
      {
        id: "s",
        title: "Our heading",
        body: "Existing body",
        kicker: "METHOD",
        caption: "Figure source",
        notes: "Our notes",
        objects: [
          { kind: "text", text: "Our heading" },
          { kind: "text", text: "Additional measurement" },
          { kind: "text", text: "Deleted text", hidden: true },
          { kind: "image", src: "ours" },
          { kind: "image", src: "removed", hidden: true },
        ],
      },
    ],
  };
  const source: any = {
    title: "Shared",
    imported: { package: "clean", width: 960, height: 540 },
    slides: [
      {
        objects: [
          { kind: "text", size: 40, w: 600, h: 100 },
          { kind: "text", size: 22, w: 600, h: 300 },
          { kind: "shape", fill: "#336699" },
        ],
      },
    ],
  };
  const first = applyCompletedTemplate(current, source, "Shared"),
    second = applyCompletedTemplate(first, source, "Again");
  for (const result of [first, second]) {
    const text = result.slides[0].objects
      .filter((o: any) => o.kind === "text")
      .map((o: any) => o.text)
      .join("\n");
    expect(text).toContain("Existing body");
    expect(text).toContain("Additional measurement");
    expect(text).toContain("Figure source");
    expect(text).not.toContain("Deleted text");
    expect(JSON.stringify(result.slides[0].objects)).not.toContain("removed");
    expect(result.slides[0].notes).toBe("Our notes");
  }
  expect(second.slides[0].body).toBe(first.slides[0].body);
  expect(current.slides[0].body).toBe("Existing body");
});
it("derives a missing imported heading from visible writing and keeps deleted objects out of built-in designs", () => {
  const current: any = {
    imported: { width: 960, height: 540 },
    slides: [
      {
        id: "s",
        title: "",
        objects: [
          { kind: "text", text: "Heading from imported file" },
          { kind: "text", text: "Keep detail" },
          { kind: "text", text: "Remove detail", hidden: true },
          { kind: "image", src: "removed", hidden: true },
        ],
      },
    ],
  };
  const shared = applyCompletedTemplate(current, { slides: [{ objects: [] }] } as any, "Shared");
  expect(shared.slides[0].title).toBe("Heading from imported file");
  expect(shared.slides[0].body).toBe("Keep detail");
  const builtIn = applyBuiltInTemplate(current, "margin");
  expect(builtIn.slides[0].body).toContain("Keep detail");
  expect(builtIn.slides[0].body).not.toContain("Remove detail");
  expect(builtIn.slides[0].objects).toHaveLength(0);
});
it("keeps long imported canvas writing in editable objects without overflowing the body metadata limit", () => {
  const writing = "Detailed measured result ".repeat(70);
  const current: any = {
    title: "Project",
    slides: [{ id: "s", title: "", body: "", objects: [{ kind: "text", text: writing }] }],
  };
  const source: any = { slides: [{ objects: [] }] };
  const result = applyCompletedTemplate(current, source, "Template");
  expect(result.slides[0].title).toBe("");
  expect(result.slides[0].body.length).toBeLessThanOrEqual(1200);
  expect(result.slides[0].objects.some((o: any) => o.text === writing)).toBe(true);
});
