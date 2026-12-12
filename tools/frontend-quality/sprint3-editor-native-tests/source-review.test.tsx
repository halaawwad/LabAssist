import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SourceReportPanelNative } from "../../../mobile/src/native/reports/SourceReportPanelNative";
const f = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/components", () => ({
  AppText: ({ children }: any) => <span>{children}</span>,
  Button: ({ title, disabled, onPress }: any) => (
    <button disabled={disabled} onClick={onPress}>
      {title}
    </button>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  useCopy: () => (en: string) => en,
  Ring: ({ value }: any) => <span>{value}%</span>,
  Panel: ({ children }: any) => <section>{children}</section>,
  kit: { stack: {} },
}));
vi.mock("@/components/Disclosure", () => ({
  Disclosure: ({ title, children }: any) => <section aria-label={title}>{children}</section>,
}));
vi.mock("@/components/MobileModal", () => ({ MobileModal: () => null }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/features/auth/client", () => ({ authClient: { authorizedRequest: f.request } }));
vi.mock("@/state/NativeSession", () => ({
  useNativeSession: () => ({ account: { id: "student", role: "STUDENT" } }),
}));
vi.mock("../../../mobile/src/native/reports/PdfDocument", () => ({ default: () => null }));
vi.mock("../../../mobile/src/native/reports/pdfFiles", () => ({
  storePDF: vi.fn(),
  sharePDF: vi.fn(),
}));
beforeEach(() => {
  f.request.mockReset();
});
afterEach(cleanup);
it("shows local document checks without running the external review", async () => {
  f.request.mockImplementation(async (path: string) =>
    path.endsWith("/analysis")
      ? {
          independentChecks: [
            { id: "pdf-page-size", status: "warning", message: "Local A4 warning", pages: [3] },
          ],
        }
      : {},
  );
  render(<SourceReportPanelNative projectId="p" archived={false} />);
  expect(await screen.findByText(/Local A4 warning/)).toBeTruthy();
  expect(f.request.mock.calls.every((call) => call[1] !== "POST")).toBe(true);
});
it("shows saved independent checks beside model findings and preserves citations", async () => {
  f.request.mockImplementation(async (path: string) =>
    path.includes("/review")
      ? {
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            summary: "Reviewed with evidence",
            coverage: "Extracts",
            findings: [
              {
                criterionId: "abstract",
                status: "present",
                evidence: "Verbatim evidence",
                suggestion: "Review details",
                pages: [4],
              },
            ],
            independentChecks: [
              { id: "pdf-page-size", status: "warning", message: "Local page warning", pages: [2] },
            ],
          },
        }
      : {},
  );
  render(<SourceReportPanelNative projectId="p" archived={false} />);
  expect(await screen.findByText(/Local page warning/)).toBeTruthy();
  expect(screen.getByText("Verbatim evidence")).toBeTruthy();
  expect(screen.getByText("Reviewed with evidence")).toBeTruthy();
});

it("does not replace an uploaded PDF disclaimer with a missing editor-field verdict", async () => {
  f.request.mockImplementation(async (path: string) =>
    path.includes("/review")
      ? {
          status: "SUCCEEDED",
          result: {
            projectMatch: {
              version: "project-match-v2",
              status: "aligned",
              projectName: "CropBot",
              reviewScope: "project",
            },
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            reviewSource: "uploaded_pdf",
            summary: "Original PDF",
            coverage: "Extracts",
            findings: [
              {
                criterionId: "disclaimer",
                status: "present",
                evidence: "University disclaimer in original PDF",
                suggestion: "Verified original",
                pages: [4],
              },
            ],
          },
        }
      : {},
  );
  render(
    <SourceReportPanelNative
      projectId="p"
      archived={false}
      verifiedFacts={[
        { criterionId: "disclaimer", status: "missing", suggestion: "Set department" },
      ]}
    />,
  );
  expect(await screen.findByText("University disclaimer in original PDF")).toBeTruthy();
  expect(screen.queryByText("Set department")).toBeNull();
  expect(screen.queryByText("100%")).toBeNull();
});

it("shows project mismatch and both supporting quotations on mobile", async () => {
  f.request.mockImplementation(async (path: string) =>
    path.includes("/review")
      ? {
          status: "SUCCEEDED",
          result: {
            reviewSchema: 2,
            pipelineVersion: "report-evidence-grounded-v8",
            findings: [],
            summary: "General checks",
            coverage: "Extracts",
            projectMatch: {
              version: "project-match-v2",
              status: "mismatch",
              projectName: "CropBot",
              reviewScope: "document_only",
              projectEvidence: "Plant detection",
              reportEvidence: "Image drawing",
              message: "فحص الملف فقط",
              explanation: "الغرض مختلف",
            },
          },
        }
      : {},
  );
  render(<SourceReportPanelNative projectId="p" archived={false} />);
  expect(await screen.findByText("التقرير لا يبدو متعلقًا بمشروعك")).toBeTruthy();
  expect(screen.getByText("فحص عام للملف — ليس تقييمًا للمشروع")).toBeTruthy();
  expect(screen.getByText(/من التقرير: Image drawing/)).toBeTruthy();
});
