import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { findReusableEvidenceSnapshot, loadEvidenceSnapshot, saveEvidenceSnapshot } from "../../src/generated-catalog/evidence-snapshot";

describe("reviewed evidence snapshots", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "lab-evidence-")); process.env.COMPONENT_EVIDENCE_DIRECTORY = dir; });
  afterEach(() => { delete process.env.COMPONENT_EVIDENCE_DIRECTORY; rmSync(dir, { recursive: true, force: true }); });
  it("round trips exact bytes and metadata, and rejects another identity", () => {
    const bytes = Buffer.from("test bytes"), sha256 = createHash("sha256").update(bytes).digest("hex");
    const evidence = { documents: [], images: [{ url: "https://example.com/a", mimeType: "image/png", data: bytes.toString("base64"), sha256, crop: { x: 1, y: 2, width: 3, height: 4 } }] };
    const id = saveEvidenceSnapshot("Example 123", evidence);
    expect(loadEvidenceSnapshot(id, "Example 123").evidence).toEqual(evidence);
    expect(saveEvidenceSnapshot("Example 123", evidence)).toBe(id);
    expect(() => loadEvidenceSnapshot(id, "Example 456")).toThrow("identity mismatch");
    const file = join(dir, `${id}.json`), stored = readFileSync(file);
    writeFileSync(file, Buffer.concat([stored, Buffer.from(" ")]));
    expect(() => loadEvidenceSnapshot(id)).toThrow("checksum mismatch");
  });
  it("rejects images whose bytes do not match their reported digest", () => {
    expect(() => saveEvidenceSnapshot("Example 123", { documents: [], images: [{ url: "https://example.com", mimeType: "image/png", data: Buffer.from("changed").toString("base64"), sha256: "0".repeat(64) }] })).toThrow("checksum mismatch");
  });
  it('refuses to persist the configured OpenAI key in evidence metadata', () => {
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'test-only-openai-secret';
    try {
      expect(() => saveEvidenceSnapshot('Example 123', {documents:[], pages:[{url:'https://example.com',title:'source',text:'test-only-openai-secret'}]})).toThrow('Evidence contains a credential');
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous;
    }
  });
  it('treats a whitespace-only disabled provider key as absent', () => {
    const previous=process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY=' ';
    try { expect(() => saveEvidenceSnapshot('Example 123', {documents:[],pages:[{url:'https://example.com',title:'example source',text:'ordinary data'}]})).not.toThrow(); }
    finally { if(previous===undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY=previous; }
  });
  it('reuses only an intact exact identity with an original image and documentary evidence', () => {
    const bytes=Buffer.from('image'), sha256=createHash('sha256').update(bytes).digest('hex');
    const evidence={documents:[],pages:[{url:'https://example.com',title:'source',text:'source'}],images:[{url:'https://example.com/a',mimeType:'image/png',data:bytes.toString('base64'),sha256}]};
    const id=saveEvidenceSnapshot('Example 123',evidence);
    expect(findReusableEvidenceSnapshot('example 123')?.id).toBe(id);
    expect(findReusableEvidenceSnapshot('Example 124')).toBeUndefined();
    writeFileSync(join(dir,`${id}.json`),'corrupt');
    expect(findReusableEvidenceSnapshot('Example 123')).toBeUndefined();
  });
});
