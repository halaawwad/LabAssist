import { Fragment, useMemo, useState } from "react";
import { safeUrl } from "../../../../shared/learning-hub/lesson-view";
import {
  CODE_COLORS,
  highlight,
  isArabicText,
  parseMarkdown,
  type Inline,
} from "../../../../shared/learning-hub/markdown";

function InlineText({ inline }: { inline: Inline[] }) {
  return (
    <>
      {inline.map((part, i) => {
        if (part.t === "bold") return <strong key={i}>{part.text}</strong>;
        if (part.t === "italic") return <em key={i}>{part.text}</em>;
        if (part.t === "code")
          return (
            <code key={i} className="rounded bg-background px-1 font-mono text-[0.85em]" dir="ltr">
              {part.text}
            </code>
          );
        if (part.t === "link") {
          const url = safeUrl(part.url);
          return url ? (
            <a key={i} href={url} target="_blank" rel="noreferrer" className="underline">
              {part.text}
            </a>
          ) : (
            <Fragment key={i}>{part.text}</Fragment>
          );
        }
        return <Fragment key={i}>{part.text}</Fragment>;
      })}
    </>
  );
}

/**
 * Safe Markdown for AI mentor answers: parsed to data and rendered as React elements (never as HTML).
 * Arabic answers read right-to-left; code blocks and inline code stay left-to-right.
 */
export function MarkdownText({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="space-y-2 text-sm leading-relaxed" dir={isArabicText(text) ? "rtl" : "auto"}>
      {blocks.map((b, i) => {
        if (b.t === "heading") {
          const Tag = b.level <= 2 ? "h3" : b.level === 3 ? "h4" : "h5";
          return (
            <Tag key={i} className="pt-1 text-sm font-semibold">
              <InlineText inline={b.inline} />
            </Tag>
          );
        }
        if (b.t === "paragraph")
          return (
            <p key={i} className="whitespace-pre-line">
              <InlineText inline={b.inline} />
            </p>
          );
        if (b.t === "quote")
          return (
            <blockquote
              key={i}
              className="whitespace-pre-line border-s-2 ps-3 text-muted-foreground"
            >
              <InlineText inline={b.inline} />
            </blockquote>
          );
        if (b.t === "list") {
          const List = b.ordered ? "ol" : "ul";
          return (
            <List key={i} className={`${b.ordered ? "list-decimal" : "list-disc"} space-y-1 ps-5`}>
              {b.items.map((item, j) => (
                <li key={j}>
                  <InlineText inline={item} />
                </li>
              ))}
            </List>
          );
        }
        if (b.t === "table")
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    {b.header.map((h, j) => (
                      <th key={j} className="border-b px-2 py-1 text-start" dir="auto">
                        <InlineText inline={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, r) => (
                    <tr key={r} className="border-t">
                      {row.map((cell, j) => (
                        <td key={j} className="px-2 py-1 align-top" dir="auto">
                          <InlineText inline={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        if (b.t === "code")
          return (
            <pre
              key={i}
              className="overflow-x-auto rounded-md border bg-background p-2 text-xs"
              dir="ltr"
            >
              <code data-lang={b.lang || undefined}>
                {highlight(b.text, b.lang).map((tok, j) => (
                  <span
                    key={j}
                    style={tok.kind === "plain" ? undefined : { color: CODE_COLORS[tok.kind] }}
                  >
                    {tok.text}
                  </span>
                ))}
              </code>
            </pre>
          );
        return <hr key={i} />;
      })}
    </div>
  );
}

/** Practice steps from a mentor answer; ticking is local to the screen and never changes task status. */
export function MentorChecklist({ items, title }: { items: string[]; title: string }) {
  const [done, setDone] = useState<number[]>([]);
  return (
    <fieldset className="space-y-1" dir={isArabicText(items.join(" ")) ? "rtl" : "auto"}>
      <legend className="text-sm font-semibold">{title}</legend>
      {items.map((item, i) => (
        <label key={i} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={done.includes(i)}
            onChange={(e) =>
              setDone((all) => (e.target.checked ? [...all, i] : all.filter((x) => x !== i)))
            }
          />
          {item}
        </label>
      ))}
    </fieldset>
  );
}
