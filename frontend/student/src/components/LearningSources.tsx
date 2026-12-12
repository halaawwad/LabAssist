import { safeUrl, sourceName } from "../../../../shared/learning-hub/lesson-view";
import type { LearningSource } from "../../../../shared/contracts/learning-hub";

/** Readable source names (never raw ids); only stored http(s) links are linked. */
export function SourceLinks({ sources, ar }: { sources: LearningSource[]; ar: boolean }) {
  return (
    <>
      {sources.map((s, i) => {
        const url = safeUrl(s.url);
        return (
          <span key={s.id} className="me-2 inline-block">
            {url ? (
              <a href={url} target="_blank" rel="noreferrer" className="underline">
                {sourceName(s, ar)}
              </a>
            ) : (
              sourceName(s, ar)
            )}
            {i < sources.length - 1 ? " ·" : ""}
          </span>
        );
      })}
    </>
  );
}
