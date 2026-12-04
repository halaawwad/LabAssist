import { useState, type FormEvent } from 'react';
import './prompt-dialog.css';

type Request = { title: string; value: string; onSubmit: (value: string) => void; required?: boolean };
/** A themed, cancellable text dialog for actions that need a short explanation. */
export function useTextDialog() {
  const [request, setRequest] = useState<Request | null>(null);
  const [value, setValue] = useState('');
  const open = (title: string, initial: string, onSubmit: (value: string) => void, required = false) => {
    setValue(initial); setRequest({ title, value: initial, onSubmit, required });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!request || (request.required && !value.trim())) return;
    request.onSubmit(value); setRequest(null);
  };
  const dialog = request && <div className="lab-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setRequest(null); }}>
    <form className="lab-text-dialog" role="dialog" aria-modal="true" aria-labelledby="lab-text-dialog-title" onSubmit={submit} onKeyDown={event => { if (event.key === 'Escape') setRequest(null); }}>
      <h2 id="lab-text-dialog-title">{request.title}</h2>
      <textarea aria-label={request.title} autoFocus value={value} onChange={event => setValue(event.target.value)} />
      <div className="lab-dialog-actions"><button type="button" onClick={() => setRequest(null)}>Cancel</button><button className="lab-dialog-submit" type="submit" disabled={request.required && !value.trim()}>Save</button></div>
    </form>
  </div>;
  return { open, dialog };
}
