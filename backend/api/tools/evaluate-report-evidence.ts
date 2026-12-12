/** Curated synthetic retrieval benchmark. Not a claim of real-report/model accuracy. */
import { retrieveEvidence } from "../src/reports/services/report-evidence";
export const cases = [
  {
    name: "late-page measurement",
    criterion: "results",
    query: "measured results accuracy",
    target: 8,
    text:
      "[Page 1] University report\n[Page 8] " +
      "assembly procedure ".repeat(120) +
      "Measured results accuracy 93 percent across twenty experiments.",
  },
  {
    name: "body rather than contents",
    criterion: "methodology",
    query: "methodology apparatus procedure",
    target: 9,
    text: "[Page 1] Cover\n[Page 2] Table of contents Methodology Results\n[Page 9] Apparatus procedure: repeat each trial under identical conditions.",
  },
  {
    name: "Arabic abstract",
    criterion: "abstract",
    query: "abstract",
    target: 3,
    text: "[Page 1] University\n[Page 3] ملخص يصف المشروع والأهداف والنتائج التجريبية.",
  },
  {
    name: "acknowledgement spelling",
    criterion: "acknowledgment",
    query: "contributions",
    target: 2,
    text: "[Page 1] University\n[Page 2] Acknowledgements We thank the workshop staff for their assistance.",
  },
  {
    name: "future work synonym",
    criterion: "conclusions",
    query: "findings recommendations",
    target: 12,
    text: "[Page 1] University\n[Page 12] Future work: extend validation to additional operating environments.",
  },
  {
    name: "standards evidence",
    criterion: "standards",
    query: "codes applied",
    target: 6,
    text: "[Page 1] University\n[Page 6] We applied IEEE safety standards to isolation and grounding.",
  },
  {
    name: "Arabic constraints",
    criterion: "constraints",
    query: "constraints",
    target: 7,
    text: "[Page 1] University\n[Page 7] قيود التكلفة والسلامة أثرت على اختيار المواد.",
  },
  {
    name: "bibliography synonym",
    criterion: "references",
    query: "sources",
    target: 15,
    text: "[Page 1] University\n[Page 15] Bibliography: sources credited with consistent citations.",
  },
];
export function evaluateRetrieval() {
  const results = cases.map((c) => {
    const r = retrieveEvidence(c.text, [[c.criterion, c.query]]),
      ids = r.manifest.selections[0].chunkIds;
    const pages = r.manifest.chunks.filter((x) => ids.includes(x.id)).map((x) => x.page);
    return {
      name: c.name,
      expectedPage: c.target,
      retrievedPages: pages,
      hit: pages.includes(c.target),
    };
  });
  return {
    dataset: "synthetic-curated-v1",
    cases: results.length,
    recallAt2: results.filter((r) => r.hit).length / results.length,
    results,
    limitation:
      "Measures source retrieval only; real CropBot/ShopMate review accuracy requires independent human labels.",
  };
}
if (require.main === module) console.log(JSON.stringify(evaluateRetrieval(), null, 2));
