const { createHash } = require("node:crypto");
const project = "0e2ad4d5-f428-5b91-a644-53c4b52f2a03";
const uuid = (key) => {
  const h = createHash("sha256")
    .update("shopmate-semester-tasks:" + key)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const phases = [
  [
    "Project scope",
    "Review smart-cart objectives",
    "Identify shopping workflow",
    "Define acceptance criteria",
    "List hardware requirements",
    "Record safety constraints",
    "Plan semester milestones",
  ],
  [
    "Background study",
    "Compare navigation methods",
    "Study barcode standards",
    "Review obstacle sensors",
    "Compare motor drivers",
    "Estimate current demand",
    "Document design alternatives",
  ],
  [
    "System design",
    "Draw system architecture",
    "Define controller interfaces",
    "Map sensor connections",
    "Plan shopping-data flow",
    "Review power distribution",
    "Approve integration plan",
  ],
  [
    "Hardware preparation",
    "Inspect purchased components",
    "Assemble controller wiring",
    "Connect motor driver",
    "Mount wheel motors",
    "Connect regulated supply",
    "Verify common grounds",
  ],
  [
    "Chassis assembly",
    "Assemble cart frame",
    "Mount electronics enclosure",
    "Align sensor brackets",
    "Secure motor mounts",
    "Route power cables",
    "Check mechanical stability",
  ],
  [
    "Motor control",
    "Implement forward drive",
    "Implement steering control",
    "Tune motor speed",
    "Test stop command",
    "Measure drive current",
    "Record motor test results",
  ],
  [
    "Navigation",
    "Implement aisle guidance",
    "Tune line detection",
    "Test turns and intersections",
    "Handle lost-path condition",
    "Test route recovery",
    "Document navigation limits",
  ],
  [
    "Obstacle detection",
    "Connect ultrasonic sensors",
    "Calibrate distance readings",
    "Define stopping threshold",
    "Test approaching obstacles",
    "Test side obstacles",
    "Record sensor uncertainty",
  ],
  [
    "Barcode scanning",
    "Connect barcode scanner",
    "Parse product codes",
    "Test repeated scans",
    "Handle unknown products",
    "Verify scan acknowledgments",
    "Record scanner test cases",
  ],
  [
    "Shopping records",
    "Design product record structure",
    "Implement cart item updates",
    "Calculate purchase totals",
    "Test item removal",
    "Validate duplicate scans",
    "Verify shopping-session reset",
  ],
  [
    "User interface",
    "Show current shopping items",
    "Display total cost",
    "Add user status indicators",
    "Handle invalid actions",
    "Test interface readability",
    "Review interaction flow",
  ],
  [
    "Integration",
    "Integrate navigation and scanning",
    "Integrate obstacle stopping",
    "Connect shopping interface",
    "Test combined power load",
    "Resolve interface timing",
    "Record integration issues",
  ],
  [
    "System verification",
    "Run navigation acceptance tests",
    "Run barcode acceptance tests",
    "Run obstacle safety tests",
    "Verify pricing calculations",
    "Repeat end-to-end shopping tests",
    "Document failed test recovery",
  ],
  [
    "Performance testing",
    "Measure scan response time",
    "Measure navigation consistency",
    "Test battery endurance",
    "Test different aisle conditions",
    "Compare results with objectives",
    "Summarize limitations",
  ],
  [
    "Documentation",
    "Write methodology chapter",
    "Prepare architecture figures",
    "Compile results tables",
    "Write discussion and constraints",
    "Review citations and references",
    "Update final report indexes",
  ],
  [
    "Final delivery",
    "Verify final demonstration",
    "Rehearse presentation",
    "Review presentation timing",
    "Proofread final report",
    "Package source and documentation",
    "Complete supervisor review checklist",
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
    "SELECT p.status,t.is_demo FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id WHERE p.id=$1",
    [project],
  );
  if (!p || p.status !== "COMPLETED" || !p.is_demo)
    throw Error("Expected completed ShopMate demo project");
  const { rows: members } = await db.query(
    "SELECT student_id FROM labassist_student.project_students WHERE project_id=$1 AND left_at IS NULL ORDER BY student_id",
    [project],
  );
  if (members.length !== 2) throw Error("Expected two original students");
  await db.query("ALTER TABLE labassist_student.project_tasks DISABLE TRIGGER USER");
  for (let week = 0; week < phases.length; week++)
    for (let item = 1; item <= 6; item++) {
      const start = new Date("2025-09-29T08:00:00Z");
      start.setUTCDate(start.getUTCDate() + week * 7);
      const finish = new Date(start);
      finish.setUTCDate(finish.getUTCDate() + Math.min(item, 5));
      const owner = members[(item - 1) % 2].student_id;
      await db.query(
        `INSERT INTO labassist_student.project_tasks(id,seed_key,project_id,created_by,assigned_to,updated_by,title,description,due_on,status,needs_help,completed_at,revision,created_at,updated_at)
 VALUES($1,$2,$3,$4,$4,$4,$5,$6,$7,'DONE',false,$8,0,$9,$8) ON CONFLICT(id) DO NOTHING`,
        [
          uuid(week + ":" + item),
          "SHOPMATE_SEMESTER_DEMO_" + week + "_" + item,
          project,
          owner,
          phases[week][item],
          "Synthetic completed-project demonstration history — " +
            phases[week][0] +
            ". Not the authors’ historical activity record.",
          finish.toISOString().slice(0, 10),
          finish.toISOString(),
          start.toISOString(),
        ],
      );
    }
  // Repair only the original synthetic seed timestamps, retaining their IDs and completed state.
  await db.query(
    "UPDATE labassist_student.project_tasks SET created_at='2025-09-29T08:00:00Z',updated_at=completed_at WHERE project_id=$1 AND seed_key LIKE 'REPO_COHORT_TASK_%' AND created_at>completed_at",
    [project],
  );
  await db.query("ALTER TABLE labassist_student.project_tasks ENABLE TRIGGER USER");
  // User explicitly authorised the currently seeded completed teams. New teams default to no consent.
  await db.query(`INSERT INTO labassist_student.project_template_permissions(project_id,allowed,consented_by)
 SELECT p.id,true,(SELECT student_id FROM labassist_student.project_students WHERE project_id=p.id AND left_at IS NULL ORDER BY student_id LIMIT 1)
 FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id
 WHERE t.is_demo AND p.status IN ('COMPLETED','ARCHIVED') AND EXISTS(SELECT 1 FROM labassist_student.project_source_documents s WHERE s.project_id=p.id AND s.kind='PRESENTATION')
 ON CONFLICT(project_id) DO NOTHING`);
};
