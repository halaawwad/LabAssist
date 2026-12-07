import { reportFilesRoot } from "../../common/storage/report-files-root";
import { Throttle } from "@nestjs/throttler";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsBase64, IsString, IsUUID, Length, MaxLength } from "class-validator";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { resolve, join, basename } from "node:path";
import { Database } from "../../database/database.service";
import { type Actor, Role } from "../../common/security/identity";
import { SessionGuard } from "../../auth/guards/session.guard";
class ReportFileDto {
  @IsUUID() id!: string;
  @IsString() @Length(1, 200) name!: string;
  @IsBase64() @MaxLength(7000000) base64!: string;
}
export function fileType(bytes: Buffer, name: string) {
  if (bytes.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP")
    return "image/webp";
  if (
    /\.txt$/i.test(name) &&
    !bytes.includes(0) &&
    Buffer.from(bytes.toString("utf8"), "utf8").equals(bytes)
  )
    return "text/plain";
  throw new BadRequestException("Choose a valid JPG, PNG, WebP, PDF or UTF-8 text file.");
}
@Throttle({ default: { limit: 360, ttl: 60000 } })
@UseGuards(SessionGuard)
@Controller("projects/:projectId/report-files")
export class ReportFilesController {
  constructor(private db: Database) {}
  private root() {
    return reportFilesRoot();
  }
  @Post() async upload(
    @Req() req: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) project: string,
    @Body() input: ReportFileDto,
  ) {
    const actor = req.actor,
      bytes = Buffer.from(input.base64, "base64");
    if (!bytes.length || bytes.length > 5 * 1024 * 1024)
      throw new BadRequestException("File size must be between 1 byte and 5 MB.");
    const name = basename(input.name.replaceAll("\\", "/")).replace(/[\x00-\x1f]/g, "");
    const mime = fileType(bytes, name),
      sha = createHash("sha256").update(bytes).digest("hex"),
      key = `reports/${project}/${input.id}`;
    return this.db.$transaction(async (tx) => {
      const members =
        await tx.$queryRaw`SELECT id FROM labassist_student.project_students WHERE project_id=${project}::uuid AND student_id=${actor.id}::uuid AND left_at IS NULL FOR SHARE`;
      if (actor.role !== Role.STUDENT || !Array.isArray(members) || !members.length)
        throw new NotFoundException("Project files not found.");
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${project}),hashtext(${input.id}))`;
      const [existing] = await tx.$queryRaw<
        { storage_key: string; sha256: string; uploaded_by: string; original_name: string }[]
      >`SELECT storage_key,sha256,uploaded_by,original_name FROM labassist_student.files WHERE id=${input.id}::uuid`;
      if (existing) {
        if (
          existing.storage_key !== key ||
          existing.sha256 !== sha ||
          existing.uploaded_by !== actor.id ||
          existing.original_name !== name
        )
          throw new ConflictException("Upload key belongs to different file content.");
        return { id: input.id, name, mime };
      }
      const filename = join(this.root(), key);
      await mkdir(resolve(filename, ".."), { recursive: true });
      try {
        await writeFile(filename, bytes, { flag: "wx" });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const old = await readFile(filename);
        if (createHash("sha256").update(old).digest("hex") !== sha)
          throw new ConflictException("Upload key already exists.");
      }
      try {
        await tx.$executeRaw`INSERT INTO labassist_student.files(id,uploaded_by,storage_key,original_name,mime_type,byte_size,sha256,status)
    VALUES(${input.id}::uuid,${actor.id}::uuid,${key},${name},${mime},${bytes.length},${sha},'READY')`;
      } catch (error) {
        await unlink(filename).catch(() => undefined);
        throw error;
      }
      return { id: input.id, name, mime };
    });
  }
  @Get(":fileId") async download(
    @Req() req: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) project: string,
    @Param("fileId", ParseUUIDPipe) file: string,
  ) {
    const [row] = await this.db.$queryRaw<
      { storage_key: string; original_name: string; mime_type: string }[]
    >`SELECT f.storage_key,f.original_name,f.mime_type FROM labassist_student.files f
   WHERE f.id=${file}::uuid AND f.status='READY' AND f.storage_key=${`reports/${project}/${file}`} AND (
    (${req.actor.role}='STUDENT' AND labassist_student.team_member(${req.actor.id}::uuid,${project}::uuid)) OR
    (${req.actor.role}='SUPERVISOR' AND labassist_student.project_supervisor(${req.actor.id}::uuid,${project}::uuid) AND EXISTS(
      SELECT 1 FROM labassist_student.report_version_files vf JOIN labassist_student.report_submissions s ON s.version_id=vf.version_id
      JOIN labassist_student.report_documents d ON d.id=s.document_id WHERE vf.file_id=f.id AND d.project_id=${project}::uuid AND s.state<>'WITHDRAWN')))`;
    if (!row) throw new NotFoundException("Report file not found.");
    try {
      return {
        id: file,
        name: row.original_name,
        mime: row.mime_type,
        base64: (await readFile(join(this.root(), row.storage_key))).toString("base64"),
      };
    } catch {
      throw new NotFoundException("Report file not found.");
    }
  }
}
