import { it, expect, vi } from "vitest";
const m = vi.hoisted(() => ({ client: { account: { id: "owner" }, authorizedRequest: vi.fn() } }));
vi.mock("../../../../shared/auth/web-session", () => ({
  apiMode: () => true,
  webClient: () => m.client,
}));
import { presentationStore, presentationWritable } from "@/lib/linkedPresentation";
it("shares one presentation workspace across simultaneous editor and upload-panel loads", async () => {
  let resolve!: (v: unknown) => void;
  m.client.authorizedRequest.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
  const first = presentationStore(),
    second = presentationStore();
  expect(m.client.authorizedRequest).toHaveBeenCalledTimes(1);
  resolve({ id: "project", readOnly: false });
  const [a, b] = await Promise.all([first, second]);
  expect(a.store).toBe(b.store);
  expect(presentationWritable()).toBe(false);
  a.store.loaded = true;
  a.store.window = { revision: 0, isOpen: true, closesAt: null };
  a.store.document = {
    id: "d",
    kind: "PRESENTATION",
    revision: 1,
    state: "DRAFT",
    savedAt: "",
    content: null,
    submissions: [],
  };
  expect(presentationWritable()).toBe(true);
});
