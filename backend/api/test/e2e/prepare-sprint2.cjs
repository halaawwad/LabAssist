const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { Client } = require("pg"),
  argon2 = require("argon2");
(async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !process.argv.includes("--reset-disposable"))
    throw Error("Dedicated TEST_DATABASE_URL and --reset-disposable required");
  const parsed = new URL(url);
  if (!parsed.pathname.endsWith("_test") || !["127.0.0.1", "localhost"].includes(parsed.hostname))
    throw Error("Local _test database required");
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query("TRUNCATE labassist_student.accounts CASCADE");
    const password = crypto.randomBytes(20).toString("base64url"),
      hash = await argon2.hash(password, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      }),
      users = {};
    let head;
    const add = async (key, role, number) => {
      const email = role === "STUDENT" ? `s${number}@stu.najah.edu` : `sprint2.${key}@najah.edu`;
      const { rows } = await db.query(
        "INSERT INTO labassist_student.accounts(role,full_name,email,university_number,employee_number,created_by,status,password_hash,activated_at) VALUES($1,$2,$3,$4,$5,$6,'ACTIVE',$7,now()) RETURNING id",
        [
          role,
          `Sprint2 ${key}`,
          email,
          role === "STUDENT" ? number : null,
          role === "STUDENT" ? null : number,
          head || null,
          hash,
        ],
      );
      users[key] = {
        id: rows[0].id,
        role,
        name: `Sprint2 ${key}`,
        identifier: role === "STUDENT" ? email : number,
        password,
      };
      return rows[0].id;
    };
    head = await add("head", "DEPARTMENT_HEAD", "0");
    for (let i = 1; i <= 5; i++) await add("supervisor" + i, "SUPERVISOR", String(8200 + i));
    for (let i = 1; i <= 30; i++) await add("student" + i, "STUDENT", String(29880000 + i));
    await add("workshop", "WORKSHOP_MANAGER", "82001");
    const term = (
      await db.query(
        "INSERT INTO labassist_student.academic_terms(name,starts_on) VALUES('Sprint2 isolated UI term',(now() AT TIME ZONE 'Asia/Hebron')::date) RETURNING id",
      )
    ).rows[0];
    await db.query("INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES($1)", [
      term.id,
    ]);
    fs.mkdirSync(".local", { recursive: true });
    fs.writeFileSync(
      ".local/sprint2-e2e-fixtures.json",
      JSON.stringify({ users, termId: term.id }),
      { mode: 0o600 },
    );
    console.log("Prepared isolated Sprint 2 identities and open academic term.");
  } finally {
    await db.end();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
