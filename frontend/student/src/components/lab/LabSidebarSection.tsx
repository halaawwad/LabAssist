import { useEffect, useId, useState, type ReactNode } from "react";

/** Collapsing changes presentation only: mounted controls keep their local state. */
export function LabSidebarSection({
  title,
  count,
  tone,
  initiallyOpen = true,
  revealKey,
  children,
}: {
  title: string;
  count?: number;
  tone?: "error" | "warning" | undefined;
  initiallyOpen?: boolean;
  revealKey?: string | undefined;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const id = useId();
  useEffect(() => {
    if (revealKey) setOpen(true);
  }, [revealKey]);
  return (
    <section className="lab-sidebar-section" data-tone={tone}>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="lab-sidebar-chevron" aria-hidden="true">
            {open ? "⌄" : "›"}
          </span>
          <span>{title}</span>
          {count !== undefined && <span className="lab-sidebar-count">{count}</span>}
        </button>
      </h2>
      <div id={id} hidden={!open} className="lab-sidebar-section-body">
        {children}
      </div>
    </section>
  );
}
