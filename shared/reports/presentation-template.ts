/** Apply an already sanitised design to current writing, preserving undo/save workflow. */
export function applyCompletedTemplate<T extends { title: string; slides: any[]; imported?: any }>(
  current: T,
  source: T,
  name: string,
): T {
  if (!source.slides.length) throw Error("This template has no slides.");
  return {
    ...current,
    status: "Draft",
    submittedAt: undefined,
    imported: { ...source.imported, name: name + " template" },
    slides: Array.from(
      { length: Math.max(current.slides.length, source.slides.length) },
      (_, index) => {
        const slide = current.slides[index] ?? {
          ...source.slides[index],
          id: crypto.randomUUID(),
          title: "",
          body: "",
          kicker: "",
          caption: "",
          notes: "",
          image: undefined,
          objects: [],
        };
        const layout = source.slides[Math.min(index, source.slides.length - 1)];
        const boxes = (layout.objects ?? []).filter((o: any) => o.kind === "text");
        const title = boxes.reduce(
          (a: any, b: any) => (!a || (b.size ?? 0) > (a.size ?? 0) ? b : a),
          null,
        );
        const body = boxes
          .filter((o: any) => o !== title)
          .sort((a: any, b: any) => b.w * b.h - a.w * a.h)[0];
        const writing = (slide.objects ?? []).filter(
          (o: any) => o.kind === "text" && !o.hidden && o.text?.trim(),
        );
        const heading = slide.title || (writing[0]?.text?.length <= 110 ? writing[0].text : "");
        const parts = [
          slide.body,
          slide.kicker,
          slide.caption,
          ...writing.filter((o: any) => o.text !== heading).map((o: any) => o.text),
        ].filter((value): value is string => typeof value === "string" && !!value.trim());
        const text = parts
          .filter(
            (value, index) =>
              !parts.some(
                (other, j) =>
                  j !== index &&
                  (other.length > value.length || (other === value && j < index)) &&
                  `\n${other}\n`.includes(`\n${value}\n`),
              ),
          )
          .join("\n");
        const objects = (layout.objects ?? [])
          .filter((o: any) => o.kind !== "image")
          .map((o: any) => ({
            ...o,
            id: crypto.randomUUID(),
            locked: o.kind === "text" ? false : o.locked,
            ...(o.kind === "text" ? { text: o === title ? heading : o === body ? text : "" } : {}),
          }));
        if (!title)
          objects.push({
            id: crypto.randomUUID(),
            kind: "text",
            text: heading,
            x: 60,
            y: 40,
            w: 840,
            h: 100,
            size: 36,
            color: "#22352d",
          });
        if (!body)
          objects.push({
            id: crypto.randomUUID(),
            kind: "text",
            text,
            x: 60,
            y: 160,
            w: 840,
            h: 260,
            size: 22,
            color: "#22352d",
          });
        for (const image of (slide.objects ?? []).filter(
          (o: any) => o.kind === "image" && !o.hidden,
        )) {
          objects.push({ ...image, id: crypto.randomUUID(), source: undefined });
        }
        if (slide.image)
          objects.push({
            id: crypto.randomUUID(),
            kind: "image",
            src: slide.image,
            x: 520,
            y: 180,
            w: 360,
            h: 240,
            fit: "contain",
          });
        return {
          ...slide,
          title: heading,
          body: text.length <= 1200 ? text : (slide.body ?? ""),
          positions: undefined,
          sourcePart: layout.sourcePart,
          sourceShapeIds: layout.sourceShapeIds,
          background: layout.background,
          objects,
        };
      },
    ),
  };
}

/** A new blank slide keeps the selected layout and its OOXML source mapping. */
export function blankTemplateSlide<
  T extends {
    id: string;
    title: string;
    body: string;
    kicker: string;
    caption: string;
    notes: string;
    objects?: any[] | undefined;
    image?: string | undefined;
  },
>(slide: T): T {
  return {
    ...slide,
    id: crypto.randomUUID(),
    title: "",
    body: "",
    kicker: "",
    caption: "",
    notes: "",
    image: undefined,
    objects: (slide.objects ?? [])
      .filter((o) => o.kind !== "image")
      .map((o) => ({
        ...o,
        id: crypto.randomUUID(),
        ...(o.kind === "text" ? { text: "", locked: false } : {}),
      })),
  };
}

/** Switch an imported deck to a built-in design without discarding any user text or photos. */
export function applyBuiltInTemplate<T extends { slides: any[]; imported?: any }>(
  current: T,
  template: string,
): T {
  if (!current.imported) return { ...current, template };
  const sx = 960 / (current.imported.width || 960),
    sy = 540 / (current.imported.height || 540);
  return {
    ...current,
    imported: undefined,
    template,
    slides: current.slides.map((slide) => {
      const text = (slide.objects ?? [])
        .filter((o: any) => o.kind === "text" && !o.hidden && o.text?.trim())
        .map((o: any) => o.text);
      const title = slide.title || text[0] || "";
      return {
        ...slide,
        title,
        body: [
          ...new Set([slide.body, ...text.filter((t: string) => t !== title)].filter(Boolean)),
        ].join("\n"),
        sourcePart: undefined,
        sourceShapeIds: undefined,
        positions: undefined,
        background: undefined,
        objects: (slide.objects ?? [])
          .filter((o: any) => o.kind === "image" && !o.hidden)
          .map((o: any) => ({
            ...o,
            source: undefined,
            x: o.x * sx,
            y: o.y * sy,
            w: o.w * sx,
            h: o.h * sy,
          })),
      };
    }),
  };
}

/** Extend an imported slide with its actual geometry and typography, not just its colour. */
export function newStyledImportedSlide<
  T extends {
    id: string;
    title: string;
    body: string;
    kicker: string;
    caption: string;
    notes: string;
    objects?: any[] | undefined;
    image?: string | undefined;
  },
>(slide: T, width = 960, height = 540): T {
  const next = blankTemplateSlide(slide);
  const texts = (next.objects ?? []).filter(
    (o) => o.kind === "text" && !o.hidden && o.w > width * 0.12 && o.h > 12,
  );
  const title = texts.slice().sort((a, b) => (b.size ?? 18) - (a.size ?? 18))[0];
  const body = texts.filter((o) => o !== title).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const background = (slide as T & { background?: string }).background || "#ffffff";
  const hex = /^#[0-9a-f]{6}$/i.test(background) ? background : "#ffffff";
  const light =
    (parseInt(hex.slice(1, 3), 16) * 299 +
      parseInt(hex.slice(3, 5), 16) * 587 +
      parseInt(hex.slice(5, 7), 16) * 114) /
    1000;
  const color = title?.color || (light < 145 ? "#ffffff" : "#183042");
  const objects = (next.objects ?? []).map((o) =>
    o === title
      ? { ...o, text: "Your next idea" }
      : o === body
        ? { ...o, text: "Add your key points here." }
        : o,
  );
  if (!title)
    objects.push({
      id: crypto.randomUUID(),
      kind: "text",
      text: "Your next idea",
      x: width * 0.1,
      y: height * 0.12,
      w: width * 0.8,
      h: height * 0.15,
      size: height * 0.065,
      color,
      font: "Arial",
      z: 20,
    });
  if (!body)
    objects.push({
      id: crypto.randomUUID(),
      kind: "text",
      text: "Add your key points here.",
      x: width * 0.1,
      y: height * 0.42,
      w: width * 0.8,
      h: height * 0.36,
      size: height * 0.04,
      color,
      font: title?.font || "Arial",
      z: 20,
    });
  return { ...next, title: "Your next idea", body: "Add your key points here.", objects };
}
