const test = require("node:test");
const assert = require("node:assert/strict");
const { seed, validate, checksum, apply } = require("../../tools/wiring-knowledge-seed.cjs");
const copy = () => structuredClone(seed);
test("reviewed knowledge validates without promoting catalog inventory to facts", () => {
  const n = validate(seed);
  assert.equal(n.facts, 68);
  assert.equal(n.components, 54);
  assert.equal(n.pins, 1733);
  assert.equal(n.references, 9);
  assert.ok(seed.referenceCircuits.every((x) => x.physicalValidation === false));
});
for (const [label, change] of [
  ["duplicate source", (d) => d.evidence.push({ ...d.evidence[0] })],
  ["duplicate fact ID", (d) => d.facts.push({ ...d.facts[0] })],
  ["duplicate semantic fact", (d) => d.facts.push({ ...d.facts[0], id: "renamed-duplicate" })],
  ["duplicate pin", (d) => d.pinSpecifications.push({ ...d.pinSpecifications[0] })],
  ["missing document revision", (d) => delete d.evidence[0].documentRevision],
  ["missing PDF source pages", (d) => (d.evidence[0].pages = [])],
  ["missing fact pages", (d) => (d.facts[0].sourceReferences[0].pages = [])],
  ["wrong fact page", (d) => (d.facts[0].sourceReferences[0].pages = [99999])],
  ["wrong fact revision", (d) => (d.facts[0].sourceReferences[0].documentRevision = "guessed")],
  ["unknown evidence", (d) => (d.facts[0].evidenceIds = ["not-reviewed"])],
  ["unverified fact", (d) => (d.facts[0].verificationStatus = "generated")],
  ["nonfinite limit", (d) => (d.facts[0].max = Infinity)],
  ["unclassified rating", (d) => delete d.facts[0].ratingKind],
  ["missing conditions", (d) => (d.facts[0].conditions = [])],
  ["invented physical verification", (d) => (d.referenceCircuits[0].physicalValidation = true)],
  ["unknown circuit part", (d) => (d.referenceCircuits[0].connections[0][0] = "missing")],
])
  test("import rejects " + label, () => {
    const d = copy();
    change(d);
    assert.throws(() => validate(d));
  });
test("checksum is key-order independent and changes with evidence", () => {
  assert.equal(checksum({ b: 2, a: { c: 3, d: 4 } }), checksum({ a: { d: 4, c: 3 }, b: 2 }));
  const d = copy();
  d.evidence[0].text += " altered";
  assert.notEqual(checksum(d), checksum(seed));
});
test("structurally valid unreviewed draft cannot reach SQL", async () => {
  const d = copy();
  d.version += "-draft";
  let writes = 0;
  await assert.rejects(
    apply(
      {
        query() {
          writes++;
        },
      },
      d,
    ),
    /not the shipped reviewed release/,
  );
  assert.equal(writes, 0);
});
test("seed is idempotent and both immutable releases are guarded", async () => {
  const stored = new Map();
  let inserts = 0,
    rolledBack = false;
  const client = {
    async query(sql, args) {
      if(sql.startsWith("SELECT current_database"))return {rows:[{db:"labassist_wiring_knowledge_test"}]};
      if (sql.startsWith("SELECT checksum"))
        return { rows: stored.has(args[0]) ? [{ checksum: stored.get(args[0]) }] : [] };
      if (sql.startsWith("INSERT")) {
        stored.set(args[0], args[1]);
        inserts++;
      }
      if (sql === "ROLLBACK") rolledBack = true;
      return { rows: [] };
    },
  };
  assert.equal((await apply(client)).inserted, true);
  assert.equal((await apply(client)).inserted, false);
  assert.equal(inserts, 3);
  stored.set(seed.version, "tampered");
  await assert.rejects(apply(client), /differs/);
  assert.equal(rolledBack, true);
  assert.equal(inserts, 3);
});
test("production guard rejects before opening a SQL transaction", async () => {
  const prior = process.env.NODE_ENV;
  let calls = 0;
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(
      apply({
        query() {
          calls++;
        },
      }),
      /Production/,
    );
    assert.equal(calls, 0);
  } finally {
    if (prior === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prior;
  }
});

test("wiring seed refuses an operational database before any writes",async()=>{
 const queries=[];
 await assert.rejects(apply({async query(sql){queries.push(sql);return{rows:[{db:"labassist_sprint1_preview"}]};}}),/Isolated/);
 assert.deepEqual(queries,["SELECT current_database() AS db"]);
});
