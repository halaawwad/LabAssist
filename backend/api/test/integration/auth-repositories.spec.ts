import * as argon2 from "argon2";
import { Database } from "../../src/database/database.service";
import { AuthRepository } from "../../src/auth/repositories/auth.repository";
import { AccountsRepository } from "../../src/accounts/repositories/accounts.repository";
import { MailRepository } from "../../src/mail/repositories/mail.repository";
import { digest, secret } from "../../src/common/security/identity";

describe("Sprint 1 PostgreSQL repository contracts", () => {
  let db: Database, auth: AuthRepository, accounts: AccountsRepository, mail: MailRepository;
  let headId: string, passwordHash: string, replacementHash: string;
  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("_test"))
      throw Error("Dedicated test database required");
    db = new Database();
    await db.$connect();
    await db.$executeRawUnsafe("TRUNCATE labassist_student.accounts CASCADE");
    auth = new AuthRepository(db);
    accounts = new AccountsRepository(db);
    mail = new MailRepository(db);
    passwordHash = await argon2.hash("RepositoryTest123!");
    replacementHash = await argon2.hash("ReplacementTest123!");
    const rows = await db.$queryRaw<
      any[]
    >`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','Repository Head','repository-head@najah.edu','0','ACTIVE',${passwordHash},now()) RETURNING id`;
    headId = rows[0].id;
  });
  afterAll(async () => {
    if (db) await db.$disconnect();
  });

  it.each([false, true])(
    "preserves account, token and session invariants with explicit transaction=%s",
    async (explicit) => {
      const work = async (tx?: any) => {
        const number = explicit ? "29876541" : "29876540";
        const email = `s${number}@stu.najah.edu`;
        const [account] = await accounts.createPendingAccount(
          "STUDENT",
          "Contract Student",
          email,
          number,
          null,
          headId,
          tx,
        );
        expect((await accounts.lockPendingAccount(account.id, tx))[0].id).toBe(account.id);
        const obsolete = digest(secret()),
          activation = digest(secret());
        await accounts.createInvitation(
          account.id,
          headId,
          obsolete,
          new Date(Date.now() + 60000),
          tx,
        );
        await accounts.revokeInvitations(account.id, tx);
        await accounts.createInvitation(
          account.id,
          headId,
          activation,
          new Date(Date.now() + 60000),
          tx,
        );
        await accounts.recordProvision(headId, account.id, tx);
        if (explicit) throw new Error("rollback contract");
        await expect(auth.activateAccount(obsolete, email, passwordHash, tx)).rejects.toThrow();
      };
      if (explicit) {
        await expect(
          accounts.transaction(async (tx) => {
            await work(tx);
          }),
        ).rejects.toThrow();
        expect(
          await auth.findLoginAccount("STUDENT", "s29876541@stu.najah.edu", "", "", ""),
        ).toEqual([]);
      } else {
        await work();
        const [account] = await auth.findLoginAccount(
          "STUDENT",
          "s29876540@stu.najah.edu",
          "",
          "",
          "",
        );
        await accounts.revokeInvitations(account.id);
        const activation = digest(secret());
        await accounts.createInvitation(
          account.id,
          headId,
          activation,
          new Date(Date.now() + 60000),
        );
        await auth.activateAccount(activation, account.email, passwordHash);
        expect((await auth.lockAccount(account.id))[0].status).toBe("ACTIVE");
        expect(await accounts.lockPendingAccount(account.id)).toEqual([]);
        expect((await accounts.lockStatusAccount(account.id))[0].role).toBe("STUDENT");
        expect((await accounts.listAccounts()).some((row) => row.id === account.id)).toBe(true);
        expect((await auth.findActiveAccount(account.id))[0].id).toBe(account.id);
        expect((await auth.lockResetRecipient(account.email))[0].id).toBe(account.id);
        const access = digest(secret()),
          refresh = digest(secret());
        await auth.createSession(
          account.id,
          access,
          refresh,
          new Date(Date.now() + 60000),
          new Date(Date.now() + 120000),
        );
        const [session] = await auth.lockRefreshSession(refresh);
        expect((await auth.findAccessSession(access))[0].session_id).toBe(session.id);
        const nextAccess = digest(secret()),
          nextRefresh = digest(secret());
        await auth.rotateSession(nextAccess, nextRefresh, new Date(Date.now() + 60000), session.id);
        expect(await auth.findAccessSession(access)).toEqual([]);
        expect(await auth.lockRefreshSession(refresh)).toEqual([]);
        expect((await auth.findAccessSession(nextAccess))[0].id).toBe(account.id);
        await auth.revokeSession(session.id);
        expect(await auth.findAccessSession(nextAccess)).toEqual([]);
        await auth.createSession(
          account.id,
          digest(secret()),
          digest(secret()),
          new Date(Date.now() + 60000),
          new Date(Date.now() + 120000),
        );
        const oldReset = digest(secret()),
          reset = digest(secret());
        await auth.createResetToken(account.id, oldReset);
        await auth.consumePreviousResetTokens(account.id);
        expect(await auth.lockResetToken(oldReset)).toEqual([]);
        await auth.createResetToken(account.id, reset);
        expect((await auth.lockResetToken(reset))[0].account_id).toBe(account.id);
        expect((await auth.lockActiveResetAccount(account.id))[0].id).toBe(account.id);
        await auth.updatePasswordHash(replacementHash, account.id);
        await auth.consumeResetTokens(account.id);
        await auth.revokeAccountSessions(account.id);
        await auth.recordPasswordReset(headId, account.id);
        expect(await auth.lockResetToken(reset)).toEqual([]);
        const [state] = await auth.lockAccount(account.id);
        expect(state.password_hash).toBe(replacementHash);
        const remaining = await db.$queryRaw<
          any[]
        >`SELECT id FROM labassist_student.auth_sessions WHERE account_id=${account.id}::uuid AND revoked_at IS NULL`;
        expect(remaining).toEqual([]);
        const events = await db.$queryRaw<
          any[]
        >`SELECT event_key FROM labassist_student.audit_events WHERE subject_id=${account.id}::uuid`;
        expect(events.map((row) => row.event_key)).toEqual(
          expect.arrayContaining(["ACCOUNT_PROVISIONED", "PASSWORD_RESET"]),
        );
      }
    },
  );
  it("persists retry delay, excludes deferred messages, and erases sent payloads", async () => {
    await mail.enqueue(headId, "encrypted-test-payload");
    const [message] = await mail.lockPendingBatch();
    expect(message.email).toBe("repository-head@najah.edu");
    await mail.scheduleRetry(message.id);
    expect(await mail.lockPendingBatch()).toEqual([]);
    const [retry] = await db.$queryRaw<
      any[]
    >`SELECT attempts,next_attempt_at FROM labassist_student.auth_mail_outbox WHERE id=${message.id}::uuid`;
    expect(retry.attempts).toBe(1);
    expect(retry.next_attempt_at.getTime()).toBeGreaterThan(Date.now());
    await mail.markSent(message.id);
    const [sent] = await db.$queryRaw<
      any[]
    >`SELECT payload,sent_at,attempts FROM labassist_student.auth_mail_outbox WHERE id=${message.id}::uuid`;
    expect(sent.payload).toBe("");
    expect(sent.sent_at).toBeInstanceOf(Date);
    expect(sent.attempts).toBe(2);
  });
});
