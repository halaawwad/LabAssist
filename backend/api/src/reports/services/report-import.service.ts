import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { Database } from "../../database/database.service";
import { Actor, Role } from "../../common/security/identity";
import { WeeklyReportsRepository } from "../repositories/weekly-reports.repository";
import { ReportWorkspacesService } from "./report-workspaces.service";
import { FINAL_RUBRIC } from "../rubrics/university-2025";
export function reportSections(text: string) {
  const pages = text.split(/(?=\[Page \d+\])/);
  return FINAL_RUBRIC.map(([id, requirement]) => {
    const pattern = new RegExp(
      id === "cover"
        ? "supervisor|prepared by"
        : id === "contents"
          ? "table of contents"
          : id === "acknowledgment"
            ? "acknowledg"
            : id === "conclusions"
              ? "conclusion"
              : id,
      "i",
    );
    const matches = pages.filter(
      (p) =>
        pattern.test(p.replace(/^\[Page \d+\]\s*/, "").slice(0, 500)) &&
        (id === "contents" ||
          !/^\[Page \d+\]\s*(table of contents|list of figures|list of tables)/i.test(p)),
    );
    return {
      id,
      requirement,
      pages: matches.map((p) => Number(p.match(/^\[Page (\d+)\]/)?.[1])).filter(Boolean),
      extract: matches
        .map((p) => p.slice(0, 1800))
        .join("\n")
        .slice(0, 8000),
      status: matches.length ? "detected" : "needs_manual_check",
    };
  });
}
export async function inspectImport(bytes: Buffer, name: string, kind: string) {
  if (!bytes.length || bytes.length > 100000000)
    throw new BadRequestException("Choose a file up to 100 MB.");
  if (kind === "FINAL") {
    if (!/\.pdf$/i.test(name) || bytes.subarray(0, 5).toString() !== "%PDF-")
      throw new BadRequestException("Choose a valid final-report PDF.");
    try {
      const parsed = await require(resolve(__dirname, "../../../tools/source-pdf.cjs")).readPdf(
        bytes,
      );
      if (parsed.pages.length > 500) throw Error("Too many pages");
      return {
        mime: "application/pdf",
        pages: parsed.pages.length,
        text: parsed.text,
        sections: reportSections(parsed.text),
      };
    } catch {
      throw new BadRequestException("PDF could not be read. Use an unlocked, valid PDF.");
    }
  }
  if (kind !== "PRESENTATION" || !/\.pptx$/i.test(name) || bytes.subarray(0, 2).toString() !== "PK")
    throw new BadRequestException("Choose a valid .pptx presentation.");
  try {
    let total = 0;
    const files = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > 300000000) throw Error("Expanded file too large");
        return /^(\[Content_Types\]\.xml|ppt\/slides\/slide\d+\.xml)$/.test(f.name);
      },
    });
    if (!files["[Content_Types].xml"]) throw Error("Not Office");
    const slides = Object.keys(files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/slide(\d+)/)![1]) - Number(b.match(/slide(\d+)/)![1]));
    if (!slides.length || slides.length > 500) throw Error("No slides");
    const text = slides
      .map(
        (n, i) =>
          "[Slide " +
          (i + 1) +
          "] " +
          [...strFromU8(files[n]).matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)]
            .map((m) => m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"))
            .join(" "),
      )
      .join("\n");
    return {
      mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      pages: slides.length,
      text,
      sections: slides.map((_, i) => ({ id: "slide-" + (i + 1), pages: [i + 1] })),
    };
  } catch {
    throw new BadRequestException("Presentation could not be read. Choose a valid .pptx file.");
  }
}
@Injectable()
export class ReportImportService {
  constructor(
    private db: Database,
    private access: WeeklyReportsRepository,
    private work: ReportWorkspacesService,
  ) {}
  async upload(
    actor: Actor,
    project: string,
    kind: string,
    file: { buffer: Buffer; originalname: string } | undefined,
    expectedRevision: number,
  ) {
    if (actor.role !== Role.STUDENT) throw new NotFoundException("Project report not found.");
    const scope = await this.access.scope(actor, project);
    if (!scope) throw new NotFoundException("Project report not found.");
    if (!scope.writable) throw new ConflictException("Archived reports are read-only.");
    if (!file || !Number.isInteger(expectedRevision) || expectedRevision < -1)
      throw new BadRequestException("Choose a file and reload the current report revision.");
    if (!["FINAL", "PRESENTATION"].includes(kind))
      throw new BadRequestException("Unknown report kind.");
    const doc: any = await this.work.read(actor, project, kind);
    if ((doc?.revision ?? -1) !== expectedRevision)
      throw new ConflictException("The report changed. Reload before uploading.");
    const window = await this.work.windowState(actor, project, kind);
    if (!window.isOpen || (window.closesAt && new Date(window.closesAt).getTime() <= Date.now()))
      throw new ConflictException(
        "Your supervisor must open editing and submissions before you upload.",
      );
    const name = file.originalname
      .replaceAll("\\", "/")
      .split("/")
      .pop()!
      .replace(/[\x00-\x1f]/g, "")
      .slice(0, 200);
    const info = await inspectImport(file.buffer, name, kind),
      id = randomUUID();
    await this.db.$executeRawUnsafe(
      "INSERT INTO labassist_student.report_imports(id,project_id,kind,uploaded_by,original_name,mime_type,sha256,byte_size,page_count,content,text_content,sections) VALUES($1::uuid,$2::uuid,$3,$4::uuid,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)",
      id,
      project,
      kind,
      actor.id,
      name,
      info.mime,
      createHash("sha256").update(file.buffer).digest("hex"),
      file.buffer.length,
      info.pages,
      file.buffer,
      info.text,
      JSON.stringify(info.sections),
    );
    const initial =
      kind === "FINAL"
        ? {
            meta: { title: name.replace(/\.pdf$/i, "") },
            sections: info.sections.map((s) => ({ id: s.id, title: s.id, blocks: [] })),
          }
        : {
            title: name.replace(/\.pptx$/i, ""),
            slides: info.sections.map((s, i) => ({
              id: s.id,
              title: "Slide " + (i + 1),
              objects: [],
            })),
          };
    const content = { ...initial, ...(doc?.content ?? {}), importedSourceId: id };
    if (kind === "FINAL") {
      const students = await this.db.$queryRawUnsafe<{ name: string; number: string }[]>(
        "SELECT a.full_name AS name,a.university_number AS number FROM labassist_student.project_students m JOIN labassist_student.accounts a ON a.id=m.student_id WHERE m.project_id=$1::uuid AND m.left_at IS NULL ORDER BY m.joined_at,a.id",
        project,
      );
      const supervisors = await this.db.$queryRawUnsafe<{ name: string }[]>(
        "SELECT a.full_name AS name FROM labassist_student.project_supervisors m JOIN labassist_student.accounts a ON a.id=m.supervisor_id WHERE m.project_id=$1::uuid ORDER BY a.full_name",
        project,
      );
      content.meta = {
        ...content.meta,
        students,
        supervisor: supervisors.map((p) => p.name).join(" / "),
      };
    }

    // A replacement upload must load its new package, not reuse the last imported canvas.
    if (kind === "PRESENTATION") delete (content as any).imported;
    if (kind === "FINAL") delete (content as any).convertedFrom;
    const ids = new Set<string>();
    const visit = (x: any): void => {
      if (typeof x === "string" && x.startsWith("labassist-report-asset:v1:"))
        JSON.parse(x.slice("labassist-report-asset:v1:".length)).forEach((v: string) => ids.add(v));
      else if (x && typeof x === "object") Object.values(x).forEach(visit);
    };
    visit(content);
    const saved = await this.work.save(actor, project, kind, {
      expectedRevision,
      content,
      assetIds: [...ids],
    });
    return { document: saved, name, pages: info.pages, sections: info.sections };
  }
}
