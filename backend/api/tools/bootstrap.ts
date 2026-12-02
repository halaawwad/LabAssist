import "../src/config/environment";
import { PrismaClient } from "@prisma/client";
import * as argon2 from "argon2";
async function main() {
  const email = process.env.BOOTSTRAP_HEAD_EMAIL?.trim().toLowerCase(),
    name = process.env.BOOTSTRAP_HEAD_NAME?.trim(),
    password = process.env.BOOTSTRAP_HEAD_PASSWORD;
  if (!email || !/^.+@najah\.edu$/.test(email) || !name || !password || password.length < 12)
    throw Error(
      "Set BOOTSTRAP_HEAD_EMAIL (@najah.edu), BOOTSTRAP_HEAD_NAME and a password of at least 12 characters.",
    );
  const db = new PrismaClient();
  try {
    const hash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(13112026)`;
      const rows = await tx.$queryRaw<
        any[]
      >`SELECT id,email,status,password_hash FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD'`;
      if (rows.length) {
        const head = rows[0];
        if (
          process.env.BOOTSTRAP_ADOPT_SHARED_HEAD !== "true" ||
          rows.length !== 1 ||
          head.email !== email ||
          head.password_hash ||
          head.status !== "PENDING_ACTIVATION"
        )
          throw Error("Department head already exists; bootstrap never replaces credentials.");
        const marker = await tx.$queryRaw<
          any[]
        >`SELECT to_regclass('labassist_shared.records') AS present`;
        if (!marker[0]?.present)
          throw Error("Shared account provenance is required before setting initial credentials.");
        const tracked = await tx.$queryRaw<
          any[]
        >`SELECT 1 FROM labassist_shared.records WHERE table_name='accounts' AND record_key->>'id'=${head.id}`;
        if (!tracked.length)
          throw Error("Only an imported shared head can receive initial credentials.");
        await tx.$executeRaw`UPDATE labassist_student.accounts SET status='ACTIVE',password_hash=${hash},activated_at=clock_timestamp() WHERE id=${head.id}::uuid`;
        return;
      }
      await tx.$executeRaw`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD',${name},${email},'0','ACTIVE',${hash},now())`;
    });
    console.log("Initial department head created.");
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
