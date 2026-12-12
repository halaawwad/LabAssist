const { test } = require("node:test");
const assert = require("node:assert/strict");
const { PDFDocument, degrees } = require("pdf-lib");
const { readPdf } = require("../../tools/source-pdf.cjs");
test("PDF analysis retains text and normalizes rotated-page coordinates", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  page.drawText("Measured result: 5 V", { x: 60, y: 700, size: 12 });
  const rotated = doc.addPage([595.28, 841.89]);
  rotated.setRotation(degrees(90));
  rotated.drawText("Rotated page evidence", { x: 60, y: 700, size: 12 });
  const bytes = Buffer.from(await doc.save());
  const parsed = await readPdf(bytes, { layout: true });
  assert.equal(parsed.pages.length, 2);
  assert.match(parsed.text, /\[Page 1\].*Measured result: 5 V/s);
  assert.equal(parsed.layout.length, 2);
  for (const p of parsed.layout)
    for (const item of p.textItems) {
      assert.ok(item.x >= 0 && item.y >= 0);
      assert.ok(item.x + item.width <= p.width + 2);
      assert.ok(item.y + item.height <= p.height + 2);
    }
  assert.equal((await readPdf(bytes)).layout, undefined);
});
