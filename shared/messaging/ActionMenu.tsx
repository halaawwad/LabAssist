import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import './action-menu.css';

export type ActionMenuItem = { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; hidden?: boolean };

/**
 * A small contextual menu (button + popover) for the original portal designs. The trigger keeps the
 * portal's own button styling; the popover uses the shared LabAssist olive palette.
 */
export function ActionMenu({ label, trigger, items, header, align = 'end', triggerClassName }: {
  label: string;
  trigger: ReactNode;
  items: ActionMenuItem[];
  header?: ReactNode;
  align?: 'start' | 'end';
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  const visible = items.filter((item) => !item.hidden);
  return (
    <span className="lab-action-menu" ref={box}>
      <button type="button" className={triggerClassName} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((value) => !value)}>
        {trigger}
      </button>
      {open && (
        <span className={`lab-action-menu-popover is-${align}`} role="menu" id={id} aria-label={label}>
          {header && <span className="lab-action-menu-header" onClick={() => setOpen(false)}>{header}</span>}
          {visible.map((item) => (
            <button key={item.label} type="button" role="menuitem" className={item.danger ? 'is-danger' : undefined} onClick={() => { setOpen(false); item.onSelect(); }}>
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

export const REACTIONS = ['👍', '❤️', '😂', '🎉', '🙏'];
/** The emoji row shown at the top of a message's action menu. */
export function ReactionPicker({ current, onPick }: { current?: string; onPick: (emoji: string | null) => void }) {
  return (
    <span className="lab-reaction-picker" role="group" aria-label="React">
      {REACTIONS.map((emoji) => (
        <button key={emoji} type="button" aria-pressed={current === emoji} aria-label={`React ${emoji}`} onClick={() => onPick(current === emoji ? null : emoji)}>{emoji}</button>
      ))}
    </span>
  );
}
