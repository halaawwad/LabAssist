/** Read legacy source-backed records without rewriting their immutable database versions. */
const object = (value: unknown): Record<string, any> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
export function normalizeFinalDocument<T>(value: unknown, fallback: T): T {
  const source = object(value),
    base = object(fallback),
    meta = object(source["meta"]),
    defaults = object(base["meta"]);
  return {
    ...base,
    ...source,
    meta: {
      ...defaults,
      ...meta,
      title: typeof meta["title"] === "string" ? meta["title"] : (defaults["title"] ?? ""),
      supervisor:
        typeof meta["supervisor"] === "string"
          ? meta["supervisor"]
          : Array.isArray(meta["supervisors"])
            ? meta["supervisors"].join(" / ")
            : (defaults["supervisor"] ?? ""),
      date: typeof meta["date"] === "string" ? meta["date"] : (defaults["date"] ?? ""),
      students: Array.isArray(meta["students"])
        ? meta["students"].map((student: any) => ({
            ...student,
            name: typeof student.name === "string" ? student.name : "",
            number: String(student.number ?? ""),
          }))
        : (defaults["students"] ?? []),
    },
    sections: (Array.isArray(source["sections"])
      ? source["sections"]
      : (base["sections"] ?? [])
    ).map((section: any, index: number) => ({
      ...section,
      id: section.id ?? `section-${index}`,
      title: section.title ?? section.id ?? "",
      blocks: Array.isArray(section.blocks)
        ? section.blocks
        : typeof section.text === "string" && section.text
          ? [{ id: `${section.id ?? index}-text`, kind: "paragraph", text: section.text }]
          : [],
    })),
  } as T;
}
export function normalizePresentation<T>(
  value: unknown,
  fallback: T,
  createSlide: (layout: any) => any,
): T {
  const source = object(value),
    base = object(fallback);
  return {
    ...base,
    ...source,
    slides: (Array.isArray(source["slides"]) ? source["slides"] : (base["slides"] ?? [])).map(
      (slide: any) => ({ ...createSlide(slide.layout), ...slide }),
    ),
  } as T;
}
