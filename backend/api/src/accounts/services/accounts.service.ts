import { registerTermAccount } from "../../project-work/term-roster";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { MailQueue } from "../../mail/services/mail-queue.service";
import { actor, Actor, digest, identity, Role, secret } from "../../common/security/identity";
import { AccountDto } from "../dto/account.dto";
import { AccountsRepository } from "../repositories/accounts.repository";
@Injectable()
export class AccountsService {
  constructor(
    private repository: AccountsRepository,
    private mail: MailQueue,
  ) {}
  private async invitation(tx: Prisma.TransactionClient, accountId: string, headId: string) {
    const token = secret(),
      expires = new Date(Date.now() + Number(process.env.ACTIVATION_HOURS ?? 24) * 3600000);
    await this.repository.revokeInvitations(accountId, tx);
    await this.repository.createInvitation(accountId, headId, digest(token), expires, tx);
    await this.mail.enqueue(tx, accountId, `${process.env.PUBLIC_APP_URL}/activate?token=${token}`);
  }
  async provision(input: AccountDto, head: Actor) {
    const result = await this.repository.transaction((tx) =>
      this.provisionInTransaction(input, head, tx),
    );
    await this.mail.flush();
    return result;
  }
  async provisionInTransaction(input: AccountDto, head: Actor, tx: Prisma.TransactionClient) {
    const data = identity(input);
    const rows = await this.repository.createPendingAccount(
      data.role,
      data.fullName,
      data.email,
      data.universityNumber ?? null,
      data.employeeNumber ?? null,
      head.id,
      tx,
    );
    if(input.termId) await registerTermAccount(tx,input.termId,rows[0].id,head.id);
    await this.invitation(tx, rows[0].id, head.id);
    await this.repository.recordProvision(head.id, rows[0].id, tx);
    return actor(rows[0]);
  }
  async resend(id: string, head: Actor) {
    await this.repository.transaction(async (tx) => {
      const rows = await this.repository.lockPendingAccount(id, tx);
      if (!rows.length) throw new BadRequestException("Pending account required.");
      await this.invitation(tx, id, head.id);
    });
    await this.mail.flush();
    return { ok: true };
  }
  async list() {
    const rows = await this.repository.listAccounts();
    return rows.map(actor);
  }
  async rename(id: string, fullName: string, head: Actor) {
    const name = fullName.trim();
    if (!name) throw new BadRequestException("Enter a full name.");
    await this.repository.transaction(async (tx) => {
      const rows = await this.repository.lockStatusAccount(id, tx);
      if (!rows.length || rows[0].role === Role.DEPARTMENT_HEAD)
        throw new BadRequestException("A non-head account is required.");
      await this.repository.rename(id, name, head.id, tx);
    });
    return { ok: true };
  }
  async removeUnused(id: string, head: Actor) {
    try {
      return await this.repository.transaction(async (tx) => {
        const rows = await this.repository.removeUnused(id, tx);
        if (!rows.length) throw new NotFoundException("An unused non-head account is required.");
        await tx.$executeRaw`INSERT INTO labassist_student.audit_events(actor_id,event_key,subject_id) VALUES(${head.id}::uuid,'UNUSED_ACCOUNT_REMOVED',${id}::uuid)`;
        return { ok: true };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2003" || error.meta?.code === "23503")
      )
        throw new ConflictException(
          "This account has linked records or history and cannot be deleted.",
        );
      throw error;
    }
  }
}
