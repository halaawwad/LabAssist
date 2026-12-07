import { resolve } from "node:path";
/** src and dist have the same depth beneath the API root; launching from the repo root is safe. */
export function reportFilesRoot() {
  return resolve(process.env.REPORT_FILES_ROOT || resolve(__dirname, "../../..", ".local/report-files"));
}
