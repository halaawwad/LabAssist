import { useState } from "react";
import type { ReportVersionPage } from "../../../../shared/reports/useReportWorkspace";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
export function ReportHistoryDialog({
  load,
  restore,
  canRestore,
  onRestored,
}: {
  load: (before?: number) => Promise<ReportVersionPage>;
  restore: (id: string) => Promise<boolean>;
  canRestore: boolean;
  onRestored?: () => void;
}) {
  const [open, setOpen] = useState(false),
    [data, setData] = useState<ReportVersionPage>({ items: [], nextBefore: null }),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<string | null>(null);
  async function read(before?: number) {
    setBusy(true);
    setError("");
    try {
      const page = await load(before);
      setData((current) => ({
        items: before ? [...current.items, ...page.items] : page.items,
        nextBefore: page.nextBefore,
      }));
    } catch {
      setError("Could not load version history. Retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          setOpen(true);
          setSelected(null);
          void read();
        }}
      >
        Version history
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Project version history</DialogTitle>
            <DialogDescription>
              Restoring creates a new draft revision and preserves all earlier versions. Unsaved
              screen edits will be replaced.
            </DialogDescription>
          </DialogHeader>
          {!canRestore && (
            <p role="status">
              Read only: this project is archived or submissions are locked. Earlier versions remain
              available for viewing.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {selected && (
            <Button
              disabled={busy || !canRestore}
              onClick={async () => {
                setBusy(true);
                try {
                  if (await restore(selected)) {
                    setSelected(null);
                    setOpen(false);
                    onRestored?.();
                  } else
                    setError(
                      "Restore was not confirmed. Your earlier versions are preserved; reload and retry.",
                    );
                } catch {
                  setError("Restore failed. Your versions are preserved; refresh and retry.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Confirm restore · Version {data.items.find((v) => v.id === selected)?.number}
            </Button>
          )}
          {!data.items.length && !busy && <p>No saved versions.</p>}
          <div style={{ maxHeight: "50vh", overflowY: "auto", display: "grid", gap: 10 }}>
            {data.items.map((version) => (
              <div
                key={version.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <span style={{ fontWeight: selected === version.id ? 700 : 400 }}>
                  Version {version.number} · {new Date(version.savedAt).toLocaleString()}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canRestore || busy}
                  onClick={() => setSelected(version.id)}
                >
                  {selected === version.id ? "Selected" : "Restore"}
                </Button>
              </div>
            ))}
          </div>
          {data.nextBefore && (
            <Button variant="secondary" disabled={busy} onClick={() => void read(data.nextBefore!)}>
              Load older versions
            </Button>
          )}
          {error && (
            <Button variant="secondary" disabled={busy} onClick={() => void read()}>
              Retry
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
