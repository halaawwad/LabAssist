import { resolve } from "node:path";
import { reportFilesRoot } from "../../src/common/storage/report-files-root";
it("keeps the default upload directory independent of launch cwd", () => {
  const old = process.env.REPORT_FILES_ROOT;
  delete process.env.REPORT_FILES_ROOT;
  const cwd = jest.spyOn(process, "cwd").mockReturnValue("C:/unrelated-launch-directory");
  try { expect(reportFilesRoot()).toBe(resolve(__dirname, "../..", ".local/report-files")); }
  finally { cwd.mockRestore(); if (old === undefined) delete process.env.REPORT_FILES_ROOT; else process.env.REPORT_FILES_ROOT = old; }
});
it("honors an explicitly configured storage directory", () => {
  const old = process.env.REPORT_FILES_ROOT;
  process.env.REPORT_FILES_ROOT = resolve(__dirname, "custom-storage");
  try { expect(reportFilesRoot()).toBe(process.env.REPORT_FILES_ROOT); }
  finally { if (old === undefined) delete process.env.REPORT_FILES_ROOT; else process.env.REPORT_FILES_ROOT = old; }
});
