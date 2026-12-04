import { apiMode, webClient } from "../../../../shared/auth/web-session";
import { ReportWorkspaceClient } from "../../../../shared/reports/useReportWorkspace";
import type { ProjectWorkspace } from "../../../../shared/contracts/project-work";
import type { Deck } from "./presentations";
export const linkedPresentation = () => apiMode(import.meta.env);
let current:
  { account: string; project: ProjectWorkspace; store: ReportWorkspaceClient<Deck> } | undefined;
type LinkedPresentationStore = NonNullable<typeof current>;
let pending: { account: string; promise: Promise<LinkedPresentationStore> } | undefined;
export async function presentationStore() {
  const client = webClient(import.meta.env),
    account = client.account?.id;
  if (!account) throw Error("A student session is required.");
  if (current?.account === account) return current;
  if (pending?.account === account) return pending.promise;
  const promise = (async () => {
    const project = await client.authorizedRequest<ProjectWorkspace>("/projects/mine");
    if (client.account?.id !== account) throw Error("The signed-in account changed.");
    const store = new ReportWorkspaceClient<Deck>(client, account, project.id, "PRESENTATION");
    current = { account, project, store };
    return current;
  })().finally(() => {
    if (pending?.promise === promise) pending = undefined;
  });
  pending = { account, promise };
  return promise;
}
export function presentationWritable() {
  if (!linkedPresentation()) return true;
  const value = current;
  return (
    !!value &&
    value.account === webClient(import.meta.env).account?.id &&
    !value.project.readOnly &&
    value.store.loaded &&
    value.store.document?.state !== "SUBMITTED" &&
    value.store.window.isOpen &&
    (!value.store.window.closesAt || Date.parse(value.store.window.closesAt) >= Date.now())
  );
}

export function presentationFeedback() {
  return current?.account === webClient(import.meta.env).account?.id
    ? (current?.store.opened?.feedback ?? [])
    : [];
}

export function presentationArchived() {
  return (
    !!current &&
    current.account === webClient(import.meta.env).account?.id &&
    !!current.project.readOnly
  );
}
