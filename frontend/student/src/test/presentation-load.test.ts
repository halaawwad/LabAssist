import type { Deck } from "@/lib/presentations";
import { it, expect, vi, beforeEach } from "vitest";
const m = vi.hoisted(() => ({
  client: { account: { id: "student" }, authorizedRequest: vi.fn() },
  store: { document: null as { content: Partial<Deck>; state: string } | null, load: vi.fn() },
  project: {
    id: "p",
    name: "CropBot",
    readOnly: false,
    originalDocuments: [] as { kind: string }[],
  },
  import: vi.fn(),
}));
vi.mock("@/lib/linkedPresentation", () => ({
  linkedPresentation: () => true,
  presentationStore: async () => ({ store: m.store, project: m.project }),
}));
vi.mock("../../../../shared/auth/web-session", () => ({ webClient: () => m.client }));
vi.mock("@/lib/presentationImport", () => ({
  importPowerPoint: (...args: unknown[]) => m.import(...args),
}));
import { loadPresentation } from "@/lib/presentationScene";
import { starterDeck } from "@/lib/presentations";
beforeEach(() => {
  vi.clearAllMocks();
  m.client.account = { id: "student" };
  m.project.readOnly = false;
  m.project.originalDocuments = [];
  m.store.document = {
    content: {
      importedSourceId: "upload",
      slides: [
        {
          id: "s",
          layout: "cover",
          title: "",
          kicker: "",
          body: "",
          caption: "",
          notes: "",
          objects: [],
        },
      ],
    },
    state: "DRAFT",
  };
  m.client.authorizedRequest.mockResolvedValue({
    base64: btoa("powerpoint"),
    name: "Uploaded.pptx",
  });
  m.import.mockResolvedValue({
    ...starterDeck("Imported"),
    imported: { package: "cHB0", name: "Uploaded.pptx", width: 960, height: 540, warnings: [] },
  });
});
it("opens a newly uploaded presentation without requiring historical originalDocuments", async () => {
  const deck = await loadPresentation();
  expect(m.import).toHaveBeenCalled();
  expect(deck?.title).toBe("Imported");
  expect(deck?.status).toBe("Draft");
});
it("keeps saved editable imported objects instead of reloading their untouched original", async () => {
  const deck = {
    ...starterDeck("My edited deck"),
    imported: { package: "cHB0", name: "Uploaded.pptx", width: 960, height: 540, warnings: [] },
  };
  deck.slides[0]!.objects = [
    {
      id: "title",
      kind: "text",
      x: 20,
      y: 30,
      w: 500,
      h: 80,
      text: "Edited title",
      size: 40,
      font: "Arial",
      color: "#000000",
    },
  ];
  m.store.document = { content: { ...deck, importedSourceId: "upload" }, state: "DRAFT" };
  const result = await loadPresentation();
  expect(result?.slides[0]?.objects?.[0]?.text).toBe("Edited title");
  expect(m.import).not.toHaveBeenCalled();
});
it("keeps old archived presentations view-only", async () => {
  m.project.readOnly = true;
  m.project.originalDocuments = [{ kind: "PRESENTATION" }];
  m.store.document = { content: {}, state: "SUBMITTED" };
  const result = await loadPresentation();
  expect(result?.status).toBe("Submitted");
  expect(m.import).toHaveBeenCalled();
});
it("discards an imported presentation after an account change", async () => {
  m.client.authorizedRequest.mockImplementationOnce(async () => {
    m.client.account = { id: "other" };
    return { base64: btoa("powerpoint"), name: "Uploaded.pptx" };
  });
  await expect(loadPresentation()).rejects.toThrow("account changed");
});
