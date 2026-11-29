const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Client } = require("pg");
const argon2 = require("argon2");

(async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !process.argv.includes("--reset-disposable"))
    throw Error(
      "TEST_DATABASE_URL and explicit --reset-disposable are required. Existing test accounts will be replaced.",
    );
  const parsed = new URL(url);
  if (!["localhost", "127.0.0.1"].includes(parsed.hostname) || !parsed.pathname.endsWith("_test"))
    throw Error("Only a local database whose name ends in _test is supported.");
  const output = path.resolve(process.env.AUTH_USERS_FILE || ".local/sprint1-capacity-users.json");
  const localRoot = path.resolve(".local") + path.sep;
  if (!output.startsWith(localRoot))
    throw Error("Credential fixtures must stay inside the ignored .local directory.");
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const name = (await db.query("SELECT current_database() AS name")).rows[0].name;
    if (name !== parsed.pathname.slice(1)) throw Error("Connected database identity mismatch.");
    await db.query("TRUNCATE labassist_student.accounts CASCADE");
    const password = crypto.randomBytes(24).toString("base64url");
    const hash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    const users = [];
    const add = async (role, number, index) => {
      const email =
        role === "STUDENT"
          ? `s${number}@stu.najah.edu`
          : `load.${role.toLowerCase()}.${index}@najah.edu`;
      await db.query(
        "INSERT INTO labassist_student.accounts(role,full_name,email,university_number,employee_number,status,password_hash,activated_at,created_by) VALUES($1,$2,$3,$4,$5,'ACTIVE',$6,now(),(SELECT id FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD' LIMIT 1))",
        [
          role,
          `Disposable ${role} ${index}`,
          email,
          role === "STUDENT" ? number : null,
          role === "STUDENT" ? null : number,
          hash,
        ],
      );
      users.push({ role, identifier: role === "STUDENT" ? email : number, password });
    };
    await add("DEPARTMENT_HEAD", "0", 1);
    const head = users.pop();
    for (let i = 1; i <= 30; i++) await add("STUDENT", String(29870000 + i), i);
    for (let i = 1; i <= 5; i++) await add("SUPERVISOR", String(8100 + i), i);
    await add("WORKSHOP_MANAGER", "81001", 1);
    users.push(head);
    for (let i = 31; i <= 60; i++) await add("STUDENT", String(29870000 + i), i);
    for (let i = 6; i <= 12; i++) await add("SUPERVISOR", String(8100 + i), i);
    for (let i = 61; i <= 94; i++) await add("STUDENT", String(29870000 + i), i);
    for (let i = 13; i <= 15; i++) await add("SUPERVISOR", String(8100 + i), i);
    for (let i = 95; i <= 200; i++) await add("STUDENT", String(29870000 + i), i);
    for (let i = 16; i <= 20; i++) await add("SUPERVISOR", String(8100 + i), i);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(users), { mode: 0o600 });
    console.log(
      `Prepared ${users.length} isolated accounts; credentials remain in ignored .local.`,
    );
  } finally {
    await db.end();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
