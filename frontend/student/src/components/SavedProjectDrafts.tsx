import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { webClient } from "../../../../shared/auth/web-session";

type Draft = { id: string; name: string; savedAt: string };
export function SavedProjectDrafts({
  projectId,
  kind,
  disabled,
  saveCurrent,
  reset,
  restore,
}: {
  projectId: string;
  kind: "FINAL" | "PRESENTATION";
  disabled: boolean;
  saveCurrent: () => Promise<boolean>;
  reset: () => Promise<boolean>;
  restore: (id: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false),
    [drafts, setDrafts] = useState<Draft[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function show() {
    setOpen(true);
    setBusy(true);
    setError("");
    try {
      setDrafts(
        await webClient(import.meta.env).authorizedRequest<Draft[]>(
          `/projects/${projectId}/report-workspaces/${kind}/drafts`,
        ),
      );
    } catch {
      setError("Could not load saved drafts. Retry.");
    } finally {
      setBusy(false);
    }
  }
  async function act(action: () => Promise<boolean>) {
    setBusy(true);
    setError("");
    try {
      if (!(await action())) throw Error();
      setOpen(false);
    } catch {
      setError("The draft could not be opened. Your current work is unchanged; retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => void show()}>
        Saved drafts
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || busy}
        onClick={() => void act(async () => (await saveCurrent()) && (await reset()))}
      >
        Save & start new
      </Button>
      {error && !open && <span role="alert">{error}</span>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="saved-project-drafts">
          <DialogHeader>
            <DialogTitle>Saved project drafts</DialogTitle>
            <DialogDescription>
              Saved ideas for your team, separate from edit history. Opening one saves your current
              work first. Start new keeps the project cover details and clears the content.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert">{error}</p>}
          {busy && <p role="status">Loading…</p>}
          {!busy && !drafts.length && (
            <p>No saved ideas yet. Choose Save Draft to keep your first one.</p>
          )}
          {drafts.map((d) => (
            <div key={d.id} className="saved-project-draft-row">
              <div>
                <strong>{d.name}</strong>
                <p>{new Date(d.savedAt).toLocaleString()}</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled || busy}
                onClick={() => void act(async () => (await saveCurrent()) && (await restore(d.id)))}
              >
                Open draft
              </Button>
            </div>
          ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
