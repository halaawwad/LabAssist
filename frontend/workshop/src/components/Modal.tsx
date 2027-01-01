import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useI18n } from '../i18n/i18nContext'

type ModalProps = {
  title: string
  subtitle?: string
  icon?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  scrollControls?: boolean
}

const focusableSelector = 'input, select, textarea, button:not(.modal-close), [href], [tabindex]:not([tabindex="-1"])'

/** Light glass dialog: Escape or a backdrop click closes it, and focus returns to the opener. */
export function Modal({ title, subtitle, icon, size = 'md', onClose, children, footer, scrollControls = false }: ModalProps) {
  const { t,language } = useI18n()
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [progress,setProgress]=useState(0)
  const syncScroll=()=>{const b=bodyRef.current;if(b)setProgress(b.scrollHeight>b.clientHeight?Math.round(b.scrollTop/(b.scrollHeight-b.clientHeight)*1000):0)}
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    const initialFocus = panel?.querySelector<HTMLElement>(focusableSelector) ?? panel
    initialFocus?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab' || !panel) return
      // Keep Tab inside the dialog.
      const items = [...panel.querySelectorAll<HTMLElement>('input, select, textarea, button, [href], [tabindex]:not([tabindex="-1"])')].filter(
        (item) => !item.hasAttribute('disabled'),
      )
      if (items.length === 0) return
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault()
        firstItem.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    document.body.classList.add('has-modal')
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('has-modal')
      opener?.focus?.()
    }
  }, [])

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className={`modal-panel modal-${size}${scrollControls?' modal-scroll-controls':''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panelRef}
        tabIndex={-1}
      >
        <header className="modal-header">
          {icon ? <span className="modal-icon" aria-hidden="true">{icon}</span> : null}
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button className="modal-close" type="button" onClick={onClose} aria-label={t('common.close')}>
            <X size={20} />
          </button>
        </header>
        {scrollControls?<div className="modal-scroll-area"><div className="modal-body" dir={language==='ar'?'rtl':'ltr'} ref={bodyRef} onScroll={syncScroll}>{children}</div><input className="modal-side-scroll" aria-label="Preview vertical scrollbar" type="range" min="0" max="1000" value={progress} onChange={e=>{const b=bodyRef.current;if(b){b.scrollTop=(b.scrollHeight-b.clientHeight)*Number(e.target.value)/1000;setProgress(Number(e.target.value))}}}/></div>:<div className="modal-body" ref={bodyRef}>{children}</div>}
        {footer ? <footer className="modal-footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  )
}
