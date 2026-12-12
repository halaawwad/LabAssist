import { useCallback, useEffect, useState } from "react";
import { webClient } from "../../../../shared/auth/web-session";
import type { SemesterSetting, SemesterType } from "../../../../shared/contracts/learning-hub";
import { semesterLabels, semesterSettingsApi } from "../../../../shared/learning-hub/client";

type Draft = { semesterType: SemesterType; startsOn: string; endsOn: string };
const api = () =>
  semesterSettingsApi((path, method, body) =>
    webClient(import.meta.env).authorizedRequest(path, method, body),
  );
const messageFor = (error: unknown) => {
  const status = (error as { status?: number } | null)?.status;
  if (status === 400)
    return "Check the dates: the semester must end after it starts and last at most one year. · تحقق من التواريخ";
  if (status === 403) return "Department head permission required. · يلزم صلاحية رئيس القسم";
  if (status === 404) return "Academic term not found. · الفصل غير موجود";
  return "Could not save semester settings. · تعذر حفظ إعدادات الفصل";
};

export function SemesterSettings() {
  const [rows, setRows] = useState<SemesterSetting[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [status, setStatus] = useState<Record<string, { ok: boolean; text: string }>>({});

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const list = await api().list();
      setRows(list);
      setDrafts(
        Object.fromEntries(
          list.map((r) => [
            r.termId,
            {
              semesterType: r.semesterType ?? "REGULAR",
              startsOn: r.startsOn ?? "",
              endsOn: r.endsOn ?? "",
            },
          ]),
        ),
      );
    } catch {
      setLoadError(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (termId: string) => {
    const draft = drafts[termId];
    if (!draft?.startsOn || !draft.endsOn || draft.endsOn <= draft.startsOn) {
      setStatus((s) => ({
        ...s,
        [termId]: {
          ok: false,
          text: "The semester must end after it starts. · يجب أن ينتهي الفصل بعد بدايته",
        },
      }));
      return;
    }
    setSaving(termId);
    try {
      const saved = await api().save(termId, draft);
      setRows((list) => list?.map((r) => (r.termId === termId ? saved : r)) ?? null);
      setStatus((s) => ({ ...s, [termId]: { ok: true, text: "Saved · تم الحفظ" } }));
    } catch (error) {
      setStatus((s) => ({ ...s, [termId]: { ok: false, text: messageFor(error) } }));
    } finally {
      setSaving(null);
    }
  };
  const update = (termId: string, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [termId]: { ...d[termId]!, ...patch } }));

  return (
    <section className="dept-panel">
      <h2>Semester settings · إعدادات الفصل</h2>
      <p>
        Set each term as a regular or summer semester with its start and end dates. · حدد نوع كل فصل
        وتاريخي البداية والنهاية.
      </p>
      {loadError ? (
        <>
          <p role="alert">Could not load terms · تعذر تحميل الفصول</p>
          <button onClick={() => void load()}>Retry · إعادة المحاولة</button>
        </>
      ) : !rows ? (
        <p>Loading · جارٍ التحميل</p>
      ) : !rows.length ? (
        <p>No academic terms yet · لا توجد فصول بعد</p>
      ) : (
        rows.map((row) => {
          const draft = drafts[row.termId]!;
          const note = status[row.termId];
          return (
            <form
              key={row.termId}
              aria-label={row.termName}
              onSubmit={(e) => {
                e.preventDefault();
                void save(row.termId);
              }}
            >
              <h3>{row.termName}</h3>
              <p>
                {row.semesterType && row.startsOn && row.endsOn
                  ? `${semesterLabels[row.semesterType][0]} · ${semesterLabels[row.semesterType][1]} · ${row.startsOn} → ${row.endsOn}`
                  : "Not configured · غير مُعد"}
              </p>
              <label>
                Type · النوع{" "}
                <select
                  value={draft.semesterType}
                  onChange={(e) =>
                    update(row.termId, { semesterType: e.target.value as SemesterType })
                  }
                >
                  {(Object.keys(semesterLabels) as SemesterType[]).map((type) => (
                    <option key={type} value={type}>
                      {semesterLabels[type][0]} · {semesterLabels[type][1]}
                    </option>
                  ))}
                </select>
              </label>{" "}
              <label>
                Starts · البداية{" "}
                <input
                  type="date"
                  required
                  value={draft.startsOn}
                  onChange={(e) => update(row.termId, { startsOn: e.target.value })}
                />
              </label>{" "}
              <label>
                Ends · النهاية{" "}
                <input
                  type="date"
                  required
                  value={draft.endsOn}
                  onChange={(e) => update(row.termId, { endsOn: e.target.value })}
                />
              </label>{" "}
              <button type="submit" disabled={saving === row.termId}>
                {saving === row.termId ? "Saving · جارٍ الحفظ" : "Save · حفظ"}
              </button>
              {note && <p role={note.ok ? "status" : "alert"}>{note.text}</p>}
            </form>
          );
        })
      )}
    </section>
  );
}
