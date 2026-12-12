const { createHash } = require("node:crypto");
const { unzipSync } = require("fflate");
const { readPdf } = require("../tools/source-pdf.cjs");
const project = "0e2ad4d5-f428-5b91-a644-53c4b52f2a03",
  term = "3c857d81-66bd-5d05-afd8-e758bea894eb";
const actor = "bf4447b8-1dd6-5f7b-ae48-a0bc1ae3fc3c",
  supervisor = "6e044423-bf5c-5630-a1ae-fd9c9d608bf0",
  manager = "11322a14-133f-47c1-8119-79c56d748682";
const notice =
  "Synthetic LabAssist demonstration history, not the authors’ historical activity or university assessment.";
const uuid = (s) => {
  const h = createHash("sha256")
    .update("shopmate-full-history-v1:" + s)
    .digest("hex");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-5" +
    h.slice(13, 16) +
    "-a" +
    h.slice(17, 20) +
    "-" +
    h.slice(20, 32)
  );
};
const sources = [
  [
    "FINAL",
    "3903f7b7-9847-46b5-b57a-2891b9eda4f3",
    "ShopMate.pdf",
    "application/pdf",
    "561b3344e660274a47bb7cbe1803a568aed75d9a9c5f2bd0ac32f110d986b986",
  ],
  [
    "PRESENTATION",
    "512224be-ee1e-4057-ac3f-55b66f4f6ab6",
    "ShopMate.pptx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "4aee66d63e3a9ba16ee6307ad7e35be5f37707a3c8d8bdb10c16413c2b267749",
  ],
];
exports.apply = async (db) => {
  if (process.env.SHARED_PROJECT_DATA !== "true" || process.env.NODE_ENV === "production") {
    const e = Error("Development shared data required");
    e.code = "SHARED_DATA_PENDING";
    throw e;
  }
  const {
    rows: [p],
  } = await db.query(
    "SELECT p.status,t.is_demo FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id WHERE p.id=$1 AND p.term_id=$2",
    [project, term],
  );
  if (!p || p.status !== "COMPLETED" || !p.is_demo)
    throw Error("Expected existing archived ShopMate development group");
  const members = (
    await db.query(
      "SELECT student_id FROM labassist_student.project_students WHERE project_id=$1 AND left_at IS NULL ORDER BY student_id",
      [project],
    )
  ).rows;
  if (members.length !== 2 || !members.some((x) => x.student_id === actor))
    throw Error("Original two-person group required");
  // Originals are fetched from a fixed university URL and content-address checked; no credentials or files go into Git.
  for (const [kind, id, name, mime, sha] of sources) {
    if (
      (
        await db.query(
          "SELECT 1 FROM labassist_student.project_source_documents WHERE project_id=$1 AND kind=$2 AND sha256=$3",
          [project, kind, sha],
        )
      ).rowCount
    )
      continue;
    const url = "https://repository.najah.edu/server/api/core/bitstreams/" + id + "/content";
    const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
    if (!response.ok) throw Error("University source download failed");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== sha)
      throw Error("University source checksum changed; manual source review required");
    const parsed =
      kind === "FINAL"
        ? await readPdf(bytes)
        : {
            pages: Object.keys(unzipSync(bytes)).filter((k) =>
              /^ppt\/slides\/slide\d+\.xml$/.test(k),
            ),
            text: "",
          };
    await db.query(
      "INSERT INTO labassist_student.project_source_documents(project_id,kind,source_url,original_name,mime_type,sha256,byte_size,page_count,content,text_content) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(project_id,kind) DO NOTHING",
      [project, kind, url, name, mime, sha, bytes.length, parsed.pages.length, bytes, parsed.text],
    );
  }
  const tables = [
    "report_documents",
    "report_versions",
    "report_submissions",
    "report_feedback",
    "workshop_days",
    "workshop_attendance",
    "workshop_attendance_confirmations",
  ];
  const disabled = (
    await db.query(
      "SELECT 1 FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='labassist_student' AND NOT g.tgisinternal AND g.tgenabled<>'O' AND c.relname=ANY($1::text[])",
      [tables],
    )
  ).rowCount;
  if (disabled)
    throw Error("Review disabled application triggers before restoring historical demo records");
  // Historical fixture restore only. FK/check constraints stay enabled and all triggers are restored inside the caller's transaction.
  for (const name of tables)
    await db.query("ALTER TABLE labassist_student." + name + " DISABLE TRIGGER USER");
  const work = [
    [
      "Requirements and user needs",
      "Defined the cart use cases, shopping-list flow and safety expectations.",
    ],
    [
      "Related work and architecture",
      "Compared smart-cart approaches and separated navigation, embedded control and user interaction.",
    ],
    [
      "Hardware selection and interfaces",
      "Documented controller, navigation, obstacle and item-verification interfaces.",
    ],
    [
      "Chassis and power planning",
      "Prepared the mechanical layout, wiring plan and safe power distribution.",
    ],
    [
      "Embedded control integration",
      "Integrated motor commands and sensor communication in the demonstration workflow.",
    ],
    ["Manual movement tests", "Checked controlled movement and recorded integration observations."],
    ["Mapping and localisation", "Prepared the indoor map and localisation workflow."],
    ["Route planning", "Connected shopping destinations to the path-planning workflow."],
    ["Obstacle detection", "Integrated stop/resume behaviour and documented safety cases."],
    ["Item scanning", "Connected product identification with the shopping interface."],
    [
      "Weight verification",
      "Documented calibration and verification assumptions for load sensing.",
    ],
    ["Authorisation and safety", "Integrated access checks and user-safety monitoring."],
    [
      "End-to-end integration",
      "Connected navigation, scanning and user interaction into one preview workflow.",
    ],
    [
      "Verification and limitations",
      "Collected demonstration verification notes and documented prototype limitations.",
    ],
    [
      "Report and presentation preparation",
      "Prepared the final report and presentation with source references.",
    ],
    [
      "Final documentation and close-out",
      "Completed the demonstration archive, source files and review hand-off.",
    ],
  ];
  for (let i = 0; i < 16; i++) {
    const date = new Date(Date.UTC(2025, 9, 6 + i * 7)),
      day = date.toISOString().slice(0, 10);
    const due = new Date(date.getTime() + 4 * 86400000).toISOString().slice(0, 10) + "T14:00:00Z";
    let period = (
      await db.query(
        "SELECT id FROM labassist_student.reporting_periods WHERE term_id=$1 AND week_start=$2::date",
        [term, day],
      )
    ).rows[0]?.id;
    if (!period) {
      period = uuid("period-" + day);
      await db.query(
        "INSERT INTO labassist_student.reporting_periods(id,seed_key,term_id,week_number,week_start,opens_at,due_at,late_until) VALUES($1,$2,$3,$4,$5,$5::date,$6,$6::timestamptz+interval '7 days') ON CONFLICT(id) DO NOTHING",
        [period, "SHOPMATE_FULL_PERIOD_" + i, term, 101 + i, day, due],
      );
    }
    let doc = (
      await db.query(
        "SELECT * FROM labassist_student.report_documents WHERE project_id=$1 AND kind='WEEKLY' AND period_id=$2",
        [project, period],
      )
    ).rows[0];
    const id = doc?.id || uuid("weekly-" + day),
      v = uuid("version-" + day),
      sub = uuid("submission-" + day);
    if (
      (await db.query("SELECT 1 FROM labassist_student.report_versions WHERE id=$1", [v])).rowCount
    )
      continue;
    const content = {
      work: work[i][1],
      tasks: work[i][0],
      progress: Math.round(((i + 1) / 16) * 100),
      progressNote: notice,
      hasDelays: i === 5,
      delayReason: i === 5 ? "Synthetic integration adjustment." : "",
      delayAction: i === 5 ? "Rechecked connections and repeated the demonstration test." : "",
      problems: notice,
      plan: i === 15 ? "Project completed; retain the read-only archive." : work[i + 1][0],
      synthetic: true,
      attachments: [],
    };
    if (!doc) {
      await db.query(
        "INSERT INTO labassist_student.report_documents(id,seed_key,project_id,kind,period_id,state,draft_content,appearance,created_by,updated_by,revision,created_at,updated_at) VALUES($1,$2,$3,'WEEKLY',$4,'SUBMITTED',$5::jsonb,'{}',$6,$6,0,$7,$7)",
        [id, "SHOPMATE_FULL_WEEK_" + i, project, period, JSON.stringify(content), actor, due],
      );
      doc = { revision: -1 };
    } else
      await db.query(
        "UPDATE labassist_student.report_documents SET state='SUBMITTED',draft_content=$2::jsonb,revision=revision+1,updated_by=$3,updated_at=now() WHERE id=$1",
        [id, JSON.stringify(content), actor],
      );
    const number = (
      await db.query(
        "SELECT coalesce(max(version_number),0)::int+1 n FROM labassist_student.report_versions WHERE document_id=$1",
        [id],
      )
    ).rows[0].n;
    const revision = doc.revision + 1;
    await db.query(
      "INSERT INTO labassist_student.report_versions(id,document_id,version_number,document_revision,content,appearance,created_by,created_at) VALUES($1,$2,$3,$4,$5::jsonb,'{}',$6,$7)",
      [v, id, number, revision, JSON.stringify(content), actor, due],
    );
    await db.query(
      "UPDATE labassist_student.report_submissions SET state='SUPERSEDED',changed_by=$2,changed_at=now(),change_reason='RESUBMISSION' WHERE document_id=$1 AND state='SUBMITTED'",
      [id, supervisor],
    );
    await db.query(
      "INSERT INTO labassist_student.report_submissions(id,seed_key,document_id,version_id,request_key,request_payload,submitted_by,submitted_at,is_late,student_note,state,first_viewed_by,first_viewed_at,changed_by) VALUES($1,$2,$3,$4,$1,'{\"demo\":true}',$5,$6,false,$7,'SUBMITTED',$8,$6::timestamptz+interval '1 day',$5)",
      [sub, "SHOPMATE_FULL_SUB_" + i, id, v, actor, due, notice, supervisor],
    );
    await db.query(
      "INSERT INTO labassist_student.report_feedback(id,submission_id,request_key,request_payload,kind,decision,body,created_by,updated_by,created_at,updated_at) VALUES($1,$2,$1,'{\"demo\":true}','REVIEW','REVIEWED',$3,$4,$4,$5::timestamptz+interval '1 day',$5::timestamptz+interval '1 day')",
      [
        uuid("feedback-" + day),
        sub,
        "Demo supervisor review: " + work[i][0] + ". " + notice,
        supervisor,
        due,
      ],
    );
  }
  await db.query(
    "UPDATE labassist_student.projects SET weekly_reports_start_on='2025-10-06' WHERE id=$1",
    [project],
  );
  // Four months of explicit demo weekday records, not inferred attendance.
  for (
    let date = new Date("2025-10-01T00:00:00Z");
    date <= new Date("2026-01-29T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + 1)
  ) {
    if (date.getUTCDay() > 4) continue;
    const day = date.toISOString().slice(0, 10);
    await db.query(
      "INSERT INTO labassist_student.workshop_days(term_id,day,is_working,opens,closes,reason,revision,updated_by) VALUES($1,$2,true,'09:00','16:00',$3,0,$4) ON CONFLICT(term_id,day) DO NOTHING",
      [term, day, notice, manager],
    );
    for (const [index, m] of members.entries()) {
      const absent = (date.getUTCDate() + index * 3) % 19 === 0;
      await db.query(
        "INSERT INTO labassist_student.workshop_attendance(term_id,day,student_id,status,revision,updated_by) VALUES($1,$2,$3,$4,0,$5) ON CONFLICT(term_id,day,student_id) DO NOTHING",
        [term, day, m.student_id, absent ? "ABSENT" : "PRESENT", manager],
      );
    }
    await db.query(
      "INSERT INTO labassist_student.workshop_attendance_confirmations(term_id,day,revision,confirmed,confirmed_by,confirmed_at) VALUES($1,$2,0,true,$3,$2::date+interval '16 hours') ON CONFLICT(term_id,day) DO NOTHING",
      [term, day, manager],
    );
  }
  for (const name of tables)
    await db.query("ALTER TABLE labassist_student." + name + " ENABLE TRIGGER USER");
};
