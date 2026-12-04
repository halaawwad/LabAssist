import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { ReportImportPanel } from "../../../shared/reports/ReportImportPanel";
import { reportImported, onReportImported } from "../../../shared/reports/import-events";
afterEach(cleanup);
const fixture = (role = "STUDENT") => ({
  account: { id: "a", role },
  authorizedRequest: vi.fn(async (path: string, method?: string) =>
    method === "POST"
      ? {
          document: { revision: 4 },
          name: "Report.pdf",
          sections: [
            { id: "abstract", pages: [3], requirement: "Abstract", extract: "Real text" },
            { id: "results", pages: [], requirement: "Results", extract: "" },
          ],
        }
      : path.endsWith("/sections")
        ? { name: null, sections: [] }
        : path.endsWith("/window")
          ? { isOpen: true, closesAt: null }
          : { revision: 3 },
  ),
});
it("saves an existing PDF with optimistic revision and displays detected and missing sections", async () => {
  const c = fixture(),
    saved = vi.fn();
  render(<ReportImportPanel client={c as any} projectId="p" kind="FINAL" onSaved={saved} />);
  const input = screen.getByLabelText("Upload final report PDF");
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, {
    target: { files: [new File(["%PDF-x"], "Report.pdf", { type: "application/pdf" })] },
  });
  expect(await screen.findByText("Saved draft · مسودة محفوظة: Report.pdf")).toBeTruthy();
  expect(screen.getByText("Real text")).toBeTruthy();
  expect(screen.getByText(/No searchable evidence/)).toBeTruthy();
  const call = c.authorizedRequest.mock.calls.find((x) => x[1] === "POST") as any;
  expect(call[2].get("expectedRevision")).toBe("3");
  expect(saved).toHaveBeenCalledTimes(1);
});
it("handles load failure without enabling upload", async () => {
  const c = fixture();
  c.authorizedRequest.mockRejectedValue(Error("offline"));
  render(<ReportImportPanel client={c as any} projectId="p" kind="FINAL" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load");
  expect(screen.getByLabelText("Upload final report PDF")).toBeDisabled();
});
it("does not upload absent or oversized files and retains failure feedback", async () => {
  const c = fixture();
  render(<ReportImportPanel client={c as any} projectId="p" kind="PRESENTATION" />);
  const input = screen.getByLabelText("Upload presentation PPTX");
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { files: [] } });
  const big = new File(["x"], "a.pptx");
  Object.defineProperty(big, "size", { value: 100000001 });
  fireEvent.change(input, { target: { files: [big] } });
  expect(screen.getByRole("alert")).toHaveTextContent("100 MB");
  c.authorizedRequest.mockImplementation(async (_p, m) => {
    if (m === "POST") throw Error("conflict");
    return { revision: 3 } as any;
  });
  fireEvent.change(input, { target: { files: [new File(["x"], "a.pptx")] } });
  expect(await screen.findByText(/Could not upload/)).toBeTruthy();
});
it("hides upload for archives and supervisor sessions", async () => {
  const c = fixture("SUPERVISOR");
  const v = render(<ReportImportPanel client={c as any} projectId="p" kind="FINAL" />);
  await waitFor(() => expect(c.authorizedRequest).toHaveBeenCalled());
  expect(screen.queryByLabelText("Upload final report PDF")).toBeNull();
  v.rerender(<ReportImportPanel client={fixture() as any} projectId="p" kind="FINAL" archived />);
  expect(screen.queryByLabelText("Upload final report PDF")).toBeNull();
});
it("cleans up native import notifications", () => {
  const fn = vi.fn(),
    stop = onReportImported(fn);
  reportImported();
  stop();
  reportImported();
  expect(fn).toHaveBeenCalledTimes(1);
});
it("keeps the detected-section list out of the original editor upload controls", async () => {
  const c = fixture();
  render(<ReportImportPanel client={c as any} projectId="p" kind="FINAL" showSections={false} />);
  const input = screen.getByLabelText("Upload final report PDF");
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, {
    target: { files: [new File(["%PDF-x"], "Report.pdf", { type: "application/pdf" })] },
  });
  await screen.findByText("Saved draft · مسودة محفوظة: Report.pdf");
  expect(screen.queryByText("Real text")).toBeNull();
  expect(document.querySelector(".report-upload-card details")).toBeNull();
});

it("rejects legacy ppt before any upload and does not label the previous file as a new save", async () => {
  const c = fixture();
  c.authorizedRequest.mockImplementation(async (path, method) =>
    path.endsWith("/sections")
      ? { name: "Old.ppt", sections: [] }
      : path.endsWith("/window")
        ? { isOpen: true }
        : ({ revision: 3 } as any),
  );
  render(<ReportImportPanel client={c as any} projectId="p" kind="PRESENTATION" />);
  const input = screen.getByLabelText("Upload presentation PPTX");
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { files: [new File(["legacy"], "Job Applications.ppt")] } });
  expect(screen.getByRole("alert")).toHaveTextContent("Save As");
  expect(screen.queryByText(/Previously saved file/)).toBeNull();
  expect(screen.queryByText(/Saved draft/)).toBeNull();
  expect(c.authorizedRequest.mock.calls.some((call) => call[1] === "POST")).toBe(false);
});

it("accepts a 45MB PowerPoint selection and sends it to the upload endpoint",async()=>{const c=fixture();render(<ReportImportPanel client={c as any} projectId="p" kind="PRESENTATION"/>);const input=screen.getByLabelText("Upload presentation PPTX");await waitFor(()=>expect(input).not.toBeDisabled());const file=new File(["PK-test"],"Our-project.pptx");Object.defineProperty(file,"size",{value:45000000});fireEvent.change(input,{target:{files:[file]}});await waitFor(()=>expect(c.authorizedRequest.mock.calls.some(call=>call[1]==="POST")).toBe(true));expect(screen.queryByText(/Maximum file size/)).toBeNull();});
