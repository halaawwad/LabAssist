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
        const text =
          slide.body ||
          (slide.objects ?? [])
            .filter((o: any) => o.kind === "text" && o.text && o.text !== slide.title)
            .map((o: any) => o.text)
            .join("\n");
        const objects = (layout.objects ?? [])
          .filter((o: any) => o.kind !== "image")
          .map((o: any) => ({
            ...o,
            id: crypto.randomUUID(),
            locked: o.kind === "text" ? false : o.locked,
            ...(o.kind === "text"
              ? { text: o === title ? slide.title : o === body ? text : "" }
              : {}),
          }));
        if (!title)
          objects.push({
            id: crypto.randomUUID(),
            kind: "text",
            text: slide.title,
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
        for (const image of (slide.objects ?? []).filter((o: any) => o.kind === "image")) {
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
export function applyBuiltInTemplate<T extends { slides: any[]; imported?: any }>(current: T, template: string): T {
  if (!current.imported) return { ...current, template };
  const sx = 960 / (current.imported.width || 960), sy = 540 / (current.imported.height || 540);
  return { ...current, imported: undefined, template, slides: current.slides.map(slide => {
    const text = (slide.objects ?? []).filter((o:any) => o.kind === "text" && o.text?.trim()).map((o:any)=>o.text);
    const title = slide.title || text[0] || "";
    return { ...slide, title, body: [...new Set([slide.body, ...text.filter((t:string)=>t !== title)].filter(Boolean))].join("\n"),
      sourcePart: undefined, sourceShapeIds: undefined, positions: undefined, background: undefined,
      objects: (slide.objects ?? []).filter((o:any)=>o.kind === "image").map((o:any)=>({ ...o, source: undefined, x:o.x*sx, y:o.y*sy, w:o.w*sx, h:o.h*sy })) };
  }) };
}
