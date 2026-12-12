import { execFileSync } from "node:child_process";
import { classifyPdfPage } from "../../src/generated-catalog/pdf-evidence";

// Small self-contained PDF, constructed with correct cross-reference offsets.
function samplePdf(): Buffer {
  const content = "BT /F1 12 Tf 40 700 Td (Pin Configuration 1OUT 1IN GND VCC) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((obj, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf);
}

it("selects a PDF pinout page with original source and page number", async () => {
  const url = "https://example.invalid/sensor.pdf";
  // PDF.js uses native ESM, which must run outside Jest's CommonJS VM.
  const script = `const {extractPdfSections}=require('./src/generated-catalog/pdf-evidence');extractPdfSections(JSON.parse(process.argv[1])).then(x=>process.stdout.write(JSON.stringify(x))).catch(e=>{console.error(e);process.exitCode=1})`;
  const result = JSON.parse(execFileSync(process.execPath, ["-r", "ts-node/register/transpile-only", "-e", script, JSON.stringify([{url,title:"Datasheet",format:"PDF",data:samplePdf().toString("base64")}])], {encoding:"utf8"}));
  expect(result).toEqual([expect.objectContaining({url,page:1,purpose:"pinout",text:expect.stringContaining("1OUT"),imageData:expect.any(String)})]);
  expect(Buffer.from(result[0].imageData, "base64").subarray(0, 8)).toEqual(Buffer.from("89504e470d0a1a0a", "hex"));
});

it("classifies mechanical evidence and ignores unrelated text", () => {
  expect(classifyPdfPage("Mechanical data PDIP package dimensions")?.purpose).toBe("mechanical");
  expect(classifyPdfPage("A marketing description for an electronic part")).toBeNull();
});
it('does not select a guide contents page as the primary pinout',()=>{
 expect(classifyPdfPage('Guide Contents Overview Pinouts Assembly Pinout Page 6')).toBeNull();
 expect(classifyPdfPage('Pinouts Power Pins: Vin Ground and signal pins')?.purpose).toBe('pinout');
});
