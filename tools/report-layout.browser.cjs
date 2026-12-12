const { chromium } = require("../node_modules/playwright"),
  fs = require("fs");
(async () => {
  const b = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    headless: true,
  });
  try {
    const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto((process.env.STUDENT_WEB_URL || "http://127.0.0.1:8080") + "/login");
    const pdfModule =
      "/@fs/" + require("node:path").resolve("shared/reports/pdf-edit.ts").replaceAll("\\", "/");
    const result = await p.evaluate(async (pdfModule) => {
      const { buildReportPdf } = await import("/src/lib/reportPdf.tsx");
      const projectMark = () => ({ kind: "agriculture", version: 1 });
      const meta = {
        title: "CropBot",
        students: [
          { name: "Noor Owaissi", number: "12217844" },
          { name: "Hala Awwad", number: "12217669" },
        ],
        supervisor: "Dr. Ashraf Armoush",
        date: "2026-12-04",
        department: "Computer Engineering",
        specialization: "Computer Engineering",
        projectMark: projectMark("CropBot", "Agricultural robot"),
      };
      const sections = [
        {
          id: "dedication",
          title: "Dedication",
          blocks: [{ id: "d", kind: "paragraph", text: "Layout verification fixture." }],
        },
        { id: "acknowledgment", title: "Acknowledgment", blocks: [] },
        { id: "disclaimer", title: "Disclaimer", blocks: [] },
        { id: "abbreviations", title: "List of Abbreviations", blocks: [] },
        {
          id: "abstract",
          title: "Abstract",
          blocks: [
            {
              id: "a",
              kind: "paragraph",
              text: "An agricultural robot integrates sensing and targeted spraying. This document verifies layout only.",
            },
          ],
        },
        {
          id: "introduction",
          title: "Introduction",
          chapter: 1,
          blocks: [
            { id: "p", kind: "paragraph", text: "Introduction layout verification. ".repeat(250) },
            ...Array.from({ length: 65 }, (_, i) => ({
              id: "heading-" + i,
              kind: "heading",
              text: "Verification subsection " + (i + 1),
            })),
          ],
        },
        {
          id: "methodology",
          title: "Methodology",
          chapter: 3,
          blocks: [
            {
              id: "figure",
              kind: "image",
              text: "Robot verification image",
              url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWioAAAAASUVORK5CYII=",
            },
            {
              id: "table",
              kind: "table",
              text: "Hardware verification table",
              rows: [
                ["Part", "Count"],
                ["Controller", "1"],
              ],
            },
          ],
        },
        {
          id: "references",
          title: "References",
          blocks: [
            { id: "ref", kind: "paragraph", text: "Layout test, not an academic submission." },
          ],
        },
      ];
      const v = await buildReportPdf(meta, sections);
      const pdfBytes = new Uint8Array(await v.blob.arrayBuffer());
      const { openPdf, pageText } = await import(/* @vite-ignore */ pdfModule);
      const doc = await openPdf(pdfBytes);
      try {
        for (let n = 2; n <= doc.numPages; n++) {
          const boxes = (await pageText(doc, n)).filter((b) => b.y < 775);
          if (boxes.some((b) => b.y < 170 || b.y + b.height > 767))
            throw Error("Header/footer overlap on page " + n);
        }
      } finally {
        await doc.dispose();
      }
      return {
        bytes: Array.from(pdfBytes),
        positions: v.positions,
      };
    }, pdfModule);
    fs.writeFileSync(".local/reports-layout-check.pdf", Buffer.from(result.bytes));
    fs.writeFileSync(".local/reports-layout-check.json", JSON.stringify(result.positions));
    console.log("PDF generated. Physical section positions:", result.positions);
    console.log("Browser exceptions:", errors);
    if (errors.length) throw Error(errors.join(","));
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
