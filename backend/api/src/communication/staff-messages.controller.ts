import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsString, IsUUID, Matches, MaxLength } from "class-validator";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { type Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
class StaffMessageDto {
  @IsString() @Matches(/\S/u) @MaxLength(4000) body!: string;
  @IsUUID() requestKey!: string;
}
@Injectable()
export class StaffMessagesService {
  constructor(private db: Database) {}
  private async scope(actor: Actor, peer: string) {
    const [other] = await this.db.$queryRaw<
      { role: string }[]
    >`SELECT role FROM labassist_student.accounts WHERE id=${peer}::uuid AND status<>'DISABLED'`;
    const staff: string[] = [Role.SUPERVISOR, Role.WORKSHOP_MANAGER, Role.STUDENT];
    if (
      !other ||
      !(
        (actor.role === Role.DEPARTMENT_HEAD && staff.includes(other.role as Role)) ||
        (staff.includes(actor.role) && other.role === Role.DEPARTMENT_HEAD)
      )
    )
      throw new ForbiddenException(
        "A department head and an eligible direct participant are required.",
      );
  }
  async list(actor: Actor, peer: string) {
    await this.scope(actor, peer);
    return this.db
      .$queryRaw`SELECT m.id,m.sender_id AS "senderId",CASE WHEN d.message_id IS NOT NULL THEN NULL ELSE COALESCE(e.body,m.body) END AS body,(d.message_id IS NOT NULL) AS "deletedForEveryone",(e.id IS NOT NULL) AS edited,(m.forward_from IS NOT NULL) AS forwarded,m.created_at AS at,m.sequence::text AS sequence
    FROM labassist_student.chat_messages m JOIN labassist_student.conversations c ON c.id=m.conversation_id
    LEFT JOIN labassist_student.chat_message_deletions d ON d.message_id=m.id
    LEFT JOIN LATERAL (SELECT id,body FROM labassist_student.chat_message_edits WHERE message_id=m.id ORDER BY created_at DESC,id DESC LIMIT 1) e ON true
    WHERE c.kind='DIRECT' AND c.peer_low=least(${actor.id}::uuid,${peer}::uuid)
      AND c.peer_high=greatest(${actor.id}::uuid,${peer}::uuid)
      AND labassist_student.conversation_access(${actor.id}::uuid,c.id)
      AND labassist_student.communication_active_member(${actor.id}::uuid,c.id)
      AND NOT EXISTS(SELECT 1 FROM labassist_student.chat_message_hidden h WHERE h.message_id=m.id AND h.account_id=${actor.id}::uuid)
    ORDER BY m.sequence`;
  }
  async send(actor: Actor, peer: string, input: StaffMessageDto) {
    await this.scope(actor, peer);
    return this.db.$transaction(async (tx) => {
      const [c] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.open_direct_conversation(${actor.id}::uuid,${peer}::uuid) AS id`;
      const [m] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT labassist_student.send_chat_message(${actor.id}::uuid,${c.id}::uuid,${input.requestKey}::uuid,${input.body}) AS id`;
      return m;
    });
  }
}
@UseGuards(SessionGuard)
@Controller("staff-messages")
export class StaffMessagesController {
  constructor(private messages: StaffMessagesService) {}
  @Get(":peerId") list(@Req() r: { actor: Actor }, @Param("peerId", ParseUUIDPipe) peer: string) {
    return this.messages.list(r.actor, peer);
  }
  @Post(":peerId") send(
    @Req() r: { actor: Actor },
    @Param("peerId", ParseUUIDPipe) peer: string,
    @Body() input: StaffMessageDto,
  ) {
    return this.messages.send(r.actor, peer, input);
  }
}
@Module({
  imports: [AuthModule],
  controllers: [StaffMessagesController],
  providers: [StaffMessagesService],
})
export class StaffMessagesModule {}
