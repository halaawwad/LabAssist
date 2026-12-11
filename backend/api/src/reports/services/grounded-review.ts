import { chunkReport, tokens } from "./report-evidence";
export type ReviewPassage = {
  id: string;
  criterionId: string;
  text: string;
  page?: number;
  section?: string;
};
const bodyCriteria = new Set([
  "abstract",
  "introduction",
  "background",
  "methodology",
  "results",
  "discussion",
  "conclusions",
]);
const topic: Record<string, RegExp> = {
  standards:
    /(?:ISO|IEC|IEEE|ASTM)\s*[-:]?\s*\d|engineering standards?|engineering specifications?|معايير هندسية|مواصفات هندسية/i,
  constraints: /constraint|trade[ -]?off|limitation|limited|budget|safety|قيود|تكلفة|محدود|مفاضلة/i,
  discussion: /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?discussion(?: of results)?\b|مناقشة/i,
};
export function buildReviewPassages(
  source: string,
  rubric: readonly (readonly [string, string])[],
  budget: number,
) {
  const chunks = chunkReport(source),
    result: ReviewPassage[] = [];
  let used = 0;
  const clip = Math.min(720, Math.max(260, Math.floor(budget / Math.max(1, rubric.length)) - 100));
  const add = (id: string, c: (typeof chunks)[number]) => {
    let text = c.text.trim();
    if (id === "discussion") {
      const at = text.search(/(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?discussion(?: of results)?\b/i);
      if (at >= 0) text = text.slice(at).trim();
    }
    text = text.slice(0, clip);
    if (text.length < 20 || result.some((p) => p.criterionId === id && p.text === text)) return;
    const p = {
      id: `evidence-${result.length + 1}`,
      criterionId: id,
      text,
      page: c.page,
      section: c.section,
    };
    const cost = renderReviewPassages([p]).length + 1;
    if (used + cost > budget) return;
    used += cost;
    result.push(p);
  };
  const ranked = rubric.map(([id, requirement]) => {
    const query = new Set(tokens(requirement));
    return {
      id,
      candidates: chunks
        .filter((c) => {
          if (c.indexPage && !["contents", "figures", "tables"].includes(id)) return false;
          if (id === "cover") return (c.page === 1 && c === chunks[0]) || c.section === "cover";
          if (topic[id])
            return (c.section === id || topic[id].test(c.text)) && c.section !== "references";
          if (
            bodyCriteria.has(id) ||
            [
              "contents",
              "figures",
              "tables",
              "abbreviations",
              "acknowledgment",
              "disclaimer",
              "references",
            ].includes(id)
          )
            return c.section === id;
          return true;
        })
        .map((c) => ({
          c,
          score:
            (c.section === id ? 100 : 0) +
            (id === "results" && quantitative.test(c.text) ? 200 : 0) +
            (id === "results" && /Requirement\s+Status|Table \d|Verified|Observed/i.test(c.text)
              ? 50
              : 0) +
            (id === "methodology" ? -40 * (c.text.match(/\bshall\b/gi)?.length ?? 0) : 0) +
            (id === "conclusions" && c.sectionStart ? 30 : 0) +
            tokens(c.text).filter((t) => query.has(t)).length,
        }))
        .sort((a, b) => b.score - a.score || a.c.offset - b.c.offset)
        .map((x) => x.c),
    };
  });
  for (const row of ranked) if (row.candidates[0]) add(row.id, row.candidates[0]);
  for (const row of ranked)
    if (row.candidates[1] && bodyCriteria.has(row.id)) add(row.id, row.candidates[1]);
  return result;
}
export function renderReviewPassages(passages: ReviewPassage[]) {
  return passages
    .map(
      (p) =>
        `[Evidence ${p.id}; criterion ${p.criterionId}] ${p.page ? `[Page ${p.page}]` : `[Section ${p.section ?? p.criterionId}]`} ${p.text}`,
    )
    .join("\n");
}
export function hasSubstantiveEvidence(p: ReviewPassage) {
  const text = p.text.replace(/\[(?:Page|Section)[^\]]*\]/g, "").trim();
  return text.length >= 80 && tokens(text).length >= 10;
}
/** Model ids are resolved only within the requested criterion. Quotes never come from another chapter. */
export function groundFindings(raw: any, passages: ReviewPassage[]) {
  return {
    ...raw,
    findings: Array.isArray(raw?.findings)
      ? raw.findings.map((f: any) => {
          const p = passages.find(
            (p) => p.id === f?.evidenceId && p.criterionId === f?.criterionId,
          );
          return {
            ...f,
            evidence: p?.text ?? "",
            status:
              !p || (f.status === "present" && !hasSubstantiveEvidence(p))
                ? "needs_manual_check"
                : f.status,
          };
        })
      : raw?.findings,
  };
}
export const manualAdvice: Record<string, string> = {
  cover:
    "راجعي الغلاف بصريًا: بيانات الجامعة والطلاب والمشرف، الأرقام الجامعية، التاريخ، وعبارة استيفاء الدرجة. وجود عنوان المشروع وحده لا يحسمها.",
  acknowledgment: "راجعي نص الشكر والمساهمات الفعلية؛ عنوان الشكر وحده لا يكفي للحكم على المحتوى.",
  disclaimer:
    "قارني نص إخلاء المسؤولية كاملًا بالنص المطلوب في نموذج الجامعة؛ وجود العنوان لا يثبت المطابقة.",
  contents:
    "قارني بنود الفهرس بأرقام الصفحات المطبوعة فعليًا، وافصلي الترقيم الروماني عن ترقيم المتن. استخراج النص لا يحسم تطابق التخطيط.",
  figures:
    "قارني أرقام الأشكال وعناوينها في الفهرس مع الأشكال داخل المتن؛ لا يلزم إضافة شكل لمجرد أنه لم يظهر بالمقتطف.",
  tables:
    "قارني أرقام الجداول وعناوينها وصفحاتها بين الفهرس والمتن. وجود قائمة جداول وحده لا يثبت تطابقها.",
  abbreviations:
    "قارني الاختصارات المستخدمة في المتن بتعريفاتها في القائمة؛ ظهور اختصار منفرد لا يثبت تعريفه.",
  abstract:
    "راجعي الملخص كاملًا للتأكد من عرض المشكلة والطريقة والنتائج وتعريف الاختصارات اللازمة. راجعي حد الصفحة ومنع الإحالات في التخطيط الأصلي.",
  introduction:
    "راجعي قسم المقدمة نفسه: المشكلة والأهداف والأهمية وتنظيم التقرير؛ الملخص لا يحل مكان دليل المقدمة.",
  background:
    "راجعي عرض الدراسات السابقة ومقارنتها وتحديد الفجوة، مع الاستشهاد بمصادر فعلية؛ العناوين وحدها لا تثبت ذلك.",
  methodology:
    "راجعي تفاصيل الأجهزة وخطوات التنفيذ وإعدادات التشغيل والسلامة بما يسمح بتكرار العمل؛ الوصف العام للنظام لا يكفي وحده.",
  standards:
    "حددي المعيار أو المواصفة المرتبطة بالتنفيذ وكيف طُبقت فعليًا. لا تضيفي معيارًا لم يُستخدم لمجرد استكمال عنوان.",
  constraints:
    "راجعي القيود التي أثرت فعلًا على التصميم والمفاضلات الناتجة عنها؛ لا يلزم فرض كل فئات القيود على كل مشروع.",
  results:
    "راجعي نتائج الاختبارات وشروطها ووحدات القياس وربطها بالأهداف. أي ادعاء دقة أو سرعة يحتاج قيمة أو إحالة لجدول يدعمه، دون اختراع قياسات.",
  discussion:
    "راجعي تفسير النتائج ومقارنتها بالأهداف والحدود؛ قد يكون هذا المحتوى داخل فصل النتائج ولا يلزم فصل منفصل.",
  conclusions:
    "راجعي ربط الاستنتاجات بالنتائج الفعلية والتوصيات القابلة للتنفيذ، دون إدخال ادعاءات لم تُختبر.",
  references:
    "راجعي تطابق الإحالات داخل المتن مع قائمة المراجع واتساق APA أو الترقيم؛ ظهور مرجع واحد لا يثبت اتساق القائمة كلها.",
};
const quantitative =
  /\b\d+(?:\.\d+)?\s*(?:%|(?:mm|cm|ms|seconds?|milliseconds?|volts?|amps?|degrees?)\b)/i;
export function verifiedIssue(type: unknown, quote: string, context: string, criterion: string) {
  if (type === "placeholder")
    return /\b(?:Figure|Table)\s+X\b|\[Name of [^\]]+\]|\bTODO\b/i.test(quote);
  if (type === "qualitative_claim")
    return (
      ["results", "discussion"].includes(criterion) &&
      /high (?:dimensional )?accuracy|minimal (?:deviation|latency)|latency was minimal|precise (?:movement|execution)|دقة عالية|انحراف طفيف/i.test(
        quote,
      ) &&
      !quantitative.test(context)
    );
  return false;
}
/** Deterministic observations are narrow: they concern this extract, never claimed absence in the whole report. */
export function localObservations(source: string, passages: ReviewPassage[]) {
  const observations: {
    criterionId: string;
    evidence: string;
    pages: number[];
    suggestion: string;
  }[] = [];
  for (const c of chunkReport(source)) {
    const match = c.text.match(/[^.\n]*(?:\bFigure X\b|\bTable X\b)[^.\n]*/i);
    if (match)
      observations.push({
        criterionId: /Figure/i.test(match[0]) ? "figures" : "tables",
        evidence: match[0].trim(),
        pages: c.page ? [c.page] : [],
        suggestion:
          "هذا الموضع يحتوي رقمًا مؤقتًا (X). استبدليه برقم الشكل أو الجدول الصحيح وحدّثي الإحالة والفهرس المرتبطين به.",
      });
  }
  for (const c of chunkReport(source)) {
    if (c.section !== "results") continue;
    const match = c.text.match(
      /Additional quantitative measurements[\s\S]{0,250}?(?:required|needed)[^.]*\./i,
    );
    if (match)
      observations.push({
        criterionId: "results",
        evidence: match[0].trim(),
        pages: c.page ? [c.page] : [],
        suggestion:
          "التقرير نفسه يذكر أن تقييمًا كميًا إضافيًا مطلوب لتوسيع تقييم الأداء. ميّزي بوضوح بين التحقق الوظيفي المنجَز والقياسات المستقبلية؛ هذه حدود معلنة واقتراح لتحسين التقييم، وليست حكمًا بفشل المشروع أو غياب النتائج.",
      });
  }
  for (const c of chunkReport(source)) {
    if (!["methodology", "results"].includes(c.section ?? "")) continue;
    const match = c.text.match(/No (?:measurements?|results?|procedure|experiments?)[^.\n]{0,70}(?:recorded|provided|described|performed)[^.\n]*\./i);
    if (match) observations.push({criterionId:c.section!,evidence:match[0].trim(),pages:c.page?[c.page]:[],suggestion:"النص نفسه يصرّح أن الإجراء أو القياسات لم تُوثّق في هذه المسودة. أكملي وصف العمل المنجَز فعليًا أو أبقي حالته غير مكتملة بوضوح، دون اختراع تجارب أو نتائج."});
  }
  for (const p of passages) {
    if (!["results", "discussion"].includes(p.criterionId) || quantitative.test(p.text)) continue;
    const match = p.text.match(
      /[^.\n]*(?:high (?:dimensional )?accuracy|minimal (?:deviation|latency)|latency was minimal)[^.\n]*/i,
    );
    if (match)
      observations.push({
        criterionId: p.criterionId,
        evidence: match[0].trim(),
        pages: p.page ? [p.page] : [],
        suggestion:
          "هذا الوصف نوعي. اربطيه بالقيمة ووحدة القياس وشروط الاختبار، أو أحِيلي إلى الجدول الذي يثبته إن كان موجودًا بمكان آخر. لا تضيفي قياسات لم تُجرَ.",
      });
  }
  return observations.filter(
    (o, i, all) => all.findIndex((x) => x.criterionId === o.criterionId) === i,
  );
}

/** Content presence is a reproducible local observation, never a whole-requirement certification. */
export const observedAdvice: Record<string, string> = {
  cover:
    "يوجد محتوى لصفحة الغلاف في المقتطف. هذا لا يثبت اكتمال كل الحقول أو مطابقة الشعار وعبارة الدرجة والتنسيق؛ يلزم فحص الغلاف الأصلي لذلك.",
  acknowledgment:
    "يوجد نص شكر فعلي في القسم المعروض. صحة أسماء المساهمين والتمويل وتفاصيل المساهمات تحتاج تأكيد أصحاب المشروع.",
  disclaimer:
    "يوجد نص إخلاء مسؤولية. مطابقة صياغته لنص الجامعة المطلوب تحتاج مقارنة النصين كاملين؛ وجود القسم لا يثبت هذه المطابقة.",
  contents:
    "يوجد فهرس محتويات. لم يُحسم تطابق كل بند مع الصفحة المطبوعة أو سلامة الترقيم من هذا المقتطف وحده.",
  figures:
    "يوجد محتوى لفهرس الأشكال أو إحالاتها. مطابقة كل عنوان ورقم مع الشكل والصفحة تحتاج فحص الفهرس والمتن معًا.",
  tables:
    "يوجد محتوى لفهرس الجداول أو إحالاتها. مطابقة الأرقام والعناوين وصفحات الجداول تحتاج فحصها مع المتن.",
  abbreviations:
    "توجد قائمة اختصارات وتعريفات في النص. هذا لا يثبت أن جميع اختصارات المتن معرّفة؛ يلزم المقارنة مع استخدامها في الأقسام.",
  abstract:
    "يوجد ملخص فعلي يصف المشروع. اكتمال المشكلة والطريقة والنتائج وحد الصفحة والإحالات تُراجع منفصلة؛ وجود النص لا يعني استيفاءها كلها.",
  introduction:
    "يوجد محتوى من فصل المقدمة نفسه، وليس من الملخص. عرض كل الأهداف والأهمية وتنظيم التقرير يحتاج مراجعة بقية الفصل.",
  background:
    "يوجد محتوى من فصل الخلفية أو الدراسات السابقة. جودة المقارنة والفجوة البحثية ودقة الإحالات تحتاج مراجعة المراجع والسياق الكامل.",
  methodology:
    "يوجد محتوى من فصل التصميم والتنفيذ. لا يثبت المقتطف وحده إمكانية تكرار التجربة؛ راجعي الخطوات والإعدادات وإجراءات السلامة معًا.",
  standards:
    "يوجد محتوى مرتبط بالمعايير أو المواصفات. يلزم تمييز ذكر المعيار عن شرح تطبيقه الفعلي؛ لا يُعد مجرد ذكره إثبات امتثال.",
  constraints:
    "يوجد محتوى مرتبط بقيود التصميم أو اعتبارات السلامة. كفاية شرح المفاضلات وأثرها على القرارات تحتاج مراجعة السياق الكامل.",
  results:
    "يوجد محتوى من فصل النتائج يتناول تجارب أو ملاحظات. تُراجع شروط الاختبارات والوحدات وربط الادعاءات بالأرقام والجداول قبل الحكم على قوة النتائج.",
  discussion:
    "يوجد محتوى من المناقشة أو تفسير النتائج. جودة المقارنة بالأهداف وتفسير الحدود والمساهمات تحتاج مراجعة السياق الكامل.",
  conclusions:
    "يوجد محتوى من الاستنتاجات أو التوصيات. لا يُثبت ذلك أن جميع الادعاءات مدعومة؛ قارنيها بما عُرض في النتائج.",
  references:
    "توجد قائمة مراجع فعلية. اتساق التنسيق وتطابق كل إحالة مع المرجع لا يُحسمان بظهور القائمة وحدها.",
};
