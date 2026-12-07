export type DraftChoice = "mine" | "theirs";
export type DraftFieldConflict = { id: string; path: string; mine: unknown; theirs: unknown };
export type DraftMerge<T> = { content: T; conflicts: DraftFieldConflict[] };
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
/** Three-way merge. Structural changes and competing edits never silently replace either author. */
export function mergeReportDraft<T>(
  base: T | undefined,
  mine: T,
  theirs: T,
  choices: Record<string, DraftChoice> = {},
): DraftMerge<T> {
  const conflicts: DraftFieldConflict[] = [];
  const competing = (a: unknown, b: unknown, path: string[]): unknown => {
    const id = JSON.stringify(path);
    if (choices[id]) return choices[id] === "mine" ? a : b;
    conflicts.push({ id, path: path.join(" → ") || "Report", mine: a, theirs: b });
    return a;
  };
  const walk = (old: unknown, a: unknown, b: unknown, path: string[]): unknown => {
    if (equal(a, b) || equal(b, old)) return a;
    if (equal(a, old)) return b;
    if (object(a) && object(b) && (object(old) || old === undefined)) {
      const result: Record<string, unknown> = {};
      const prior = object(old) ? old : {};
      for (const key of new Set([...Object.keys(prior), ...Object.keys(a), ...Object.keys(b)])) {
        const next = walk(prior[key], a[key], b[key], [...path, key]);
        if (next !== undefined) result[key] = next;
      }
      return result;
    }
    if (Array.isArray(old) && Array.isArray(a) && Array.isArray(b)) {
      const ids = (rows: unknown[]) =>
        rows.every((row) => object(row) && typeof row["id"] === "string") &&
        new Set(rows.map((row) => (row as { id: string }).id)).size === rows.length;
      if (
        ids(old) &&
        ids(a) &&
        ids(b) &&
        equal(
          old.map((row) => row.id),
          a.map((row) => row.id),
        ) &&
        equal(
          old.map((row) => row.id),
          b.map((row) => row.id),
        )
      ) {
        return old.map((row, index) => walk(row, a[index], b[index], [...path, String(row.id)]));
      }
    }
    return competing(a, b, path);
  };
  return { content: walk(base, mine, theirs, []) as T, conflicts };
}
export function conflictText(value: unknown): string {
  if (value === undefined) return "Deleted / محذوف";
  if (typeof value === "string")
    return value.startsWith("data:") || value.startsWith("labassist-report-asset:")
      ? "Media attachment / مرفق"
      : value;
  return JSON.stringify(
    value,
    (_key, item) =>
      typeof item === "string" &&
      (item.startsWith("data:") || item.startsWith("labassist-report-asset:"))
        ? "[Media attachment]"
        : item,
    2,
  );
}
