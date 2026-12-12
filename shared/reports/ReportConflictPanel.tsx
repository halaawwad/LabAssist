import "./report-panels.css";
import { useState } from "react";
import type { ReportDraftConflict } from "./useReportWorkspace";
import { conflictText, type DraftChoice } from "./draft-merge";
export function ReportConflictPanel({
  conflict,
  onResolve,
  busy,
}: {
  conflict: ReportDraftConflict<unknown>;
  onResolve: (choices: Record<string, DraftChoice>) => Promise<boolean>;
  busy: boolean;
}) {
  const [choices, setChoices] = useState<Record<string, DraftChoice>>({});
  return (
    <section
      role="alert"
      style={{
        padding: 20,
        border: "1px solid #ddc991",
        borderRadius: 18,
        background: "#fff8e9",
        marginBottom: 16,
      }}
    >
      <h3>Review teammate changes · مراجعة تعديل زميلتك</h3>
      <p>
        Your writing is still here. Changes to different parts are combined. Choose which version to
        keep where both edited the same part. Nothing is submitted automatically.
      </p>
      {conflict.merge.conflicts.map((field, index) => (
        <fieldset
          key={field.id}
          style={{ padding: 16, marginBlock: 12, border: "1px solid #ddc991", borderRadius: 12 }}
        >
          <legend>
            Change {index + 1} · التعديل {index + 1}
          </legend>
          {(["mine", "theirs"] as const).map((choice) => (
            <label key={choice} style={{ display: "block", marginBlock: 10 }}>
              <input
                type="radio"
                name={field.id}
                checked={choices[field.id] === choice}
                onChange={() => setChoices({ ...choices, [field.id]: choice })}
                disabled={busy}
              />
              {choice === "mine"
                ? " Keep my version · احتفظي بتعديلي"
                : " Keep teammate version · احتفظي بتعديل زميلتي"}
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {conflictText(field[choice])}
              </p>
            </label>
          ))}
        </fieldset>
      ))}
      <button
        className="report-action-button"
        type="button"
        disabled={busy || conflict.merge.conflicts.some((f) => !choices[f.id])}
        onClick={() => void onResolve(choices)}
      >
        Save reviewed draft · حفظ النسخة المراجعة
      </button>
    </section>
  );
}
