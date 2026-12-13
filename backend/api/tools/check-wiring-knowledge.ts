import "../src/config/environment";
import { Database } from "../src/database/database.service";
import { loadKnowledge, knowledgeChecksum } from "../src/circuit-advisory/knowledge-store";
import { analyzeCircuit, type Model } from "../src/circuit-advisory/engine";
import { normalizeCircuitInput } from "../src/project-work/circuit-input";
import type { ArchiveData } from "../../../shared/contracts/circuits";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const escape = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
async function main() {
  const db = new Database();
  await db.$connect();
  try {
    const k = await loadKnowledge(db);
    const models = await db.$queryRaw<
      Model[]
    >`SELECT m.id,m.version,m.definition,COALESCE((SELECT jsonb_agg(jsonb_build_object('index',p.pin_index,'name',p.name,'kind',p.kind,'direction',p.direction,'connector',p.connector,'voltage',p.voltage) ORDER BY p.pin_index) FROM labassist_student.catalog_pins p WHERE p.model_id=m.id AND p.model_version=m.version),'[]'::jsonb) pins FROM labassist_student.catalog_models m WHERE m.sealed`;
    const results = [];
    for (const c of k.cases) {
      const endpoint = (id: string, name: string) => {
        const p = c.parts.find((p) => p.id === id)!;
        const m = models.find((m) => m.id === p.type && m.version === p.modelVersion);
        const pin = m?.pins.find((p) => p.name === name);
        if (!pin) throw Error("Missing canonical pin " + id + ":" + name);
        return { partId: id, pin: pin.index, pinName: name };
      };
      const data = (await normalizeCircuitInput(db, {
        parts: c.parts,
        wires: c.connections.map(([a, an, b, bn], i) => ({
          id: c.id + ":" + i,
          from: endpoint(a, an),
          to: endpoint(b, bn),
          type: "power",
          gauge: 22,
          color: "#526443",
        })),
      })) as ArchiveData;
      const relevant = models.filter((m) =>
        c.parts.some((p) => p.type === m.id && p.modelVersion === m.version),
      );
      const r = analyzeCircuit(data, relevant, "ar", c.pinRoles as any, "", true, k),
        codes = r.findings.map((f) => f.code);
      const passed =
        r.status === c.expected.status &&
        c.expected.requiredCodes.every((x) => codes.includes(x)) &&
        c.expected.forbiddenCodes.every((x) => !codes.includes(x));
      results.push({ id: c.id, passed, status: r.status, codes, graphHash: r.graphHash });
    }
    const report = {
      version: k.version,
      checksum: knowledgeChecksum(k),
      checkedAt: new Date().toISOString(),
      catalogModels: models.length,
      results,
    };
    const out = resolve(__dirname, "../../../docs/acceptance");
    mkdirSync(out, { recursive: true });
    writeFileSync(
      resolve(out, "sprint7-wiring-knowledge-results.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    const refs = (ids: string[]) =>
      ids
        .map((id) => {
          const e = k.evidence.find((e) => e.id === id)!;
          return e.url ? `<a href="${escape(e.url)}">${escape(id)}</a>` : escape(id);
        })
        .join("، ");
    const body = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>مراجعة بيانات التشبيك — LabAssist</title><style>body{font:17px/1.8 Arial;max-width:1050px;margin:35px auto;padding:20px;background:#f8f8f1;color:#203527}h1,h2{color:#48623b}table{border-collapse:collapse;width:100%;background:white}td,th{border:1px solid #ccd6c6;padding:10px;text-align:right}code{direction:ltr;unicode-bidi:isolate;display:inline-block}article{padding:20px;margin:20px 0;background:white;border:1px solid #ccd6c6;border-radius:14px}small{color:#526443}a{color:#335f46}pre{white-space:pre-wrap;direction:ltr;text-align:left;font-size:14px}.good{color:#326229}.bad{color:#a22}@media print{article{break-inside:avoid}body{margin:0}}</style><h1>بيانات قاعدة معرفة التشبيك</h1><p>الإصدار: <code>${escape(k.version)}</code> — تحقق المصادر: ${escape(k.verifiedOn)}</p><p>هذه أمثلة مصطنعة للتحقق، وليست دارات محفوظة باسم نور أو حلا. «لم يُكتشف خطأ» تعني ضمن الفحوص المتاحة فقط. لا توجد محاكاة فعلية للتيار أو الحرارة أو البرنامج.</p><p>Checksum: <code>${escape(report.checksum)}</code></p><h2>الحقائق الكهربائية (${k.facts.length})</h2><table><tr><th>القطعة والإصدار</th><th>المعلومة والقيمة</th><th>الأطراف</th><th>المصدر والحدود</th></tr>${k.facts
      .map((f) => {
        const x = f as any;
        return `<tr><td>${escape(f.model)} v${f.modelVersion}</td><td>${escape(f.quantity)}<br><code>${escape(x.value ?? (x.min !== undefined ? x.min + "–" + x.max : x.direction))} ${escape(x.unit)}</code></td><td><code>${escape(f.pins.join(", "))}</code></td><td>${refs(f.evidenceIds)}<br>${escape(x.screeningPolicy ?? f.limitations)}</td></tr>`;
      })
      .join(
        "",
      )}</table><h2>ما لم نوثقه</h2>${k.profiles.map((p) => `<p><b>${escape(p.model)}</b>: ${escape(p.unknown.join("؛ "))}</p>`).join("")}<p>باقي موديلات الكتالوج بلا ملفات كهربائية شاملة في هذا الإصدار؛ لا ننقل لها أرقام قطع أخرى. 20mA و50mA قيم مرجعية مخزنة وليستا دليلًا على أن مجموع أحمال الدارة ضمن الحدود. فحص 3.3V هو تحذير محافظ لمجال المنطق الاسمي وليس حد التلف المطلق.</p><h2>أمثلة الشبكات (${k.cases.length})</h2>${k.cases
      .map((c) => {
        const r = results.find((r) => r.id === c.id)!;
        return `<article><h3>${escape(c.titleAr)} <span class="${r.passed ? "good" : "bad"}">${r.passed ? "✓ النتيجة طابقت المتوقع" : "✕ النتيجة خالفت المتوقع"}</span></h3><p>${escape(c.explanationAr)}</p><p>${c.parts
          .map((p) => {
            const x = p as any;
            return `<code>${escape(p.id)}=${escape(p.type)} v${p.modelVersion}${x.voltage !== undefined ? " " + x.voltage + "V" : ""}${x.enabled !== undefined ? " enabled=" + x.enabled : ""}${x.resistance !== undefined ? " " + x.resistance + "Ω" : ""}</code>`;
          })
          .join(
            " · ",
          )}</p><table><tr><th>من</th><th>إلى</th></tr>${c.connections.map(([a, an, b, bn]) => `<tr><td><code>${escape(a)}:${escape(an)}</code></td><td><code>${escape(b)}:${escape(bn)}</code></td></tr>`).join("")}</table><p>الأدوار المعلنة: <code>${escape(JSON.stringify(c.pinRoles))}</code></p><p>الحالة المتوقعة: <code>${escape(c.expected.status)}</code> — الفعلية: <code>${escape(r.status)}</code><br>الأكواد الفعلية: <code>${escape(r.codes.join(", ") || "لا توجد")}</code></p><p>المراجع: ${refs(c.evidenceIds)}</p><small>الموصلات من نوع power هنا تمثل توصيلًا مثاليًا؛ شكل السلك لا يثبت تحمل التيار أو ملاءمة التجميع الفعلي.</small></article>`;
      })
      .join(
        "",
      )}<h2>المراجع</h2>${k.evidence.map((e) => `<p><b>${escape(e.id)}</b>: ${escape(e.title)} — ${escape(e.section)}<br>${e.url ? `<a href="${escape(e.url)}">${escape(e.url)}</a>` : "قاعدة داخلية للمشروع وليست داتا شيت مصنع"}</p>`).join("")}<p>إعادة التحقق: <code>npm run knowledge:check</code>. إعادة Seed لا تضيف نسخًا مكررة ولا تعدل دارات الطلاب.</p></html>`;
    writeFileSync(resolve(out, "sprint7-wiring-knowledge.html"), body, "utf8");
    console.log(
      JSON.stringify({
        version: k.version,
        passed: results.filter((r) => r.passed).length,
        total: results.length,
        failed: results.filter((r) => !r.passed),
        report: resolve(out, "sprint7-wiring-knowledge.html"),
      }),
    );
    if (results.some((r) => !r.passed)) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
