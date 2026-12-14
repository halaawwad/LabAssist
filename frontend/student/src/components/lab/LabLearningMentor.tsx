import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LearningMentor } from "../LearningMentor";
import { webClient } from "../../../../../shared/auth/web-session";
import { learningHubApi } from "../../../../../shared/learning-hub/client";
import type {
  LearningWorkspaceSummary,
  MentorCircuitInput,
} from "../../../../../shared/contracts/learning-hub";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";
/** Reuses Sprint8 conversations and permissions inside the live Lab; no copy of the Mentor UI. */
export function LabLearningMentor({
  revision,
  getCircuit,
  ar,
}: {
  revision?: string | undefined;
  getCircuit: () => MentorCircuitInput | undefined;
  ar: boolean;
}) {
  const [open, setOpen] = useState(false),
    [workspaces, setWorkspaces] = useState<LearningWorkspaceSummary[]>([]),
    [workspace, setWorkspace] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError("");
    let active = true;
    void learningHubApi((p, m, b) => webClient(import.meta.env).authorizedRequest(p, m, b))
      .home()
      .then(
        (home) => {
          if (!active) return;
          const available = home.workspaces.filter((w) => w.status === "ACTIVE");
          setLoading(false);
          setWorkspaces(available);
          setWorkspace((old) =>
            available.some((w) => w.id === old) ? old : (available[0]?.id ?? ""),
          );
        },
        () => {
          if (active) {
            setLoading(false);
            setError(
              ar
                ? "تعذر تحميل مساحات التعلم المسموحة."
                : "Could not load permitted learning workspaces.",
            );
          }
        },
      );
    return () => {
      active = false;
    };
  }, [open, ar]);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {ar ? "ناقش الدارة مع المرشد" : "Discuss circuit with Mentor"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{ar ? "المرشد · الدارة الحالية" : "Mentor · current circuit"}</DialogTitle>
          </DialogHeader>
          {error && <p role="alert">{error}</p>}
          {!loading && workspaces.length > 0 && (
            <label>
              {ar ? "مساحة التعلم" : "Learning workspace"}
              <select
                aria-label="Circuit Mentor workspace"
                value={workspace}
                onChange={(e) => setWorkspace(e.target.value)}
              >
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {loading ? (
            <p role="status">{ar ? "جارٍ تحميل مساحة التعلم…" : "Loading learning workspace…"}</p>
          ) : error ? null : workspace ? (
            <LearningMentor
              key={workspace}
              workspaceId={workspace}
              archived={false}
              ar={ar}
              circuit={{ revisionKey: revision, getSnapshot: getCircuit }}
            />
          ) : (
            <div className="lab-mentor-empty">
              <strong>
                {ar
                  ? "المرشد يحتاج مساحة تعلم للمشروع"
                  : "Mentor needs a project learning workspace"}
              </strong>
              <p>
                {ar
                  ? "ما في مساحة تعلم نشطة متاحة لحسابك حاليًا. افتح Learning Hub وأنشئ مساحة مشروعك أو استخدم مساحة متاحة؛ بعدها ارجع هون لمناقشة التشبيكة."
                  : "No active learning workspace is available to your account. Open Learning Hub to create your project workspace or use an available one, then return to discuss this circuit."}
              </p>
              <Link to="/learning-hub" onClick={() => setOpen(false)}>
                {ar ? "افتح Learning Hub" : "Open Learning Hub"} →
              </Link>
              <small>
                {ar
                  ? "الفحص الكهربائي والتوصيلات شغّالين بدون مساحة تعلم."
                  : "Electrical checking and wiring remain available without a learning workspace."}
              </small>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
