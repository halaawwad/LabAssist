import { BadRequestException } from '@nestjs/common';
import * as yauzl from 'yauzl';
import * as CFB from 'cfb';
import * as CRC32 from 'crc-32';
import { SaxesParser } from 'saxes';

const containerError = () => new BadRequestException('Invalid or unsupported document container.');
const MAX_UNCOMPRESSED = 100 * 1024 * 1024;
const OOXML: Record<string, { entry: string; type: string }> = {
  '.docx': { entry: 'word/document.xml', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml' },
  '.xlsx': { entry: 'xl/workbook.xml', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' },
  '.pptx': { entry: 'ppt/presentation.xml', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml' },
};
function validManifest(xml: string, expected: {entry:string;type:string}): boolean {
  let root = false, match = false, invalid = false;
  try {
    const parser = new SaxesParser({ xmlns: true });
    parser.on('doctype', () => { invalid = true; });
    parser.on('opentag', tag => {
      if (!root) { root = tag.local === 'Types' && tag.uri === 'http://schemas.openxmlformats.org/package/2006/content-types'; if (!root) invalid = true; }
      if (tag.local === 'Override' && tag.uri === 'http://schemas.openxmlformats.org/package/2006/content-types') {
        const part=tag.attributes.PartName, type=tag.attributes.ContentType;
        if (part?.value === '/' + expected.entry && type?.value === expected.type) match = true;
      }
    });
    parser.write(xml).close();
    return root && match && !invalid;
  } catch { return false; }
}

/** Inspect the archive directory and the bounded OOXML content-type manifest without extracting files. */
export async function validateZipContainer(bytes: Buffer, extension: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (err, zip) => {
      if (err || !zip) return reject(containerError());
      let settled = false, entries = 0, total = 0, manifest: string | undefined;
      const names = new Set<string>();
      const fail = () => { if (!settled) { settled = true; zip.close(); reject(containerError()); } };
      zip.on('error', fail);
      zip.on('entry', entry => {
        const name = entry.fileName;
        if (++entries > 10000 || entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod) ||
          name.startsWith('/') || name.includes('\\') || name.split('/').some((part: string) => part === '..') || names.has(name) ||
          entry.uncompressedSize > MAX_UNCOMPRESSED || (total += entry.uncompressedSize) > MAX_UNCOMPRESSED) return fail();
        names.add(name);
        const readManifest = name === '[Content_Types].xml' && !!OOXML[extension];
        if (readManifest && entry.uncompressedSize > 256 * 1024) return fail();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return fail();
          const chunks: Buffer[] = []; let size = 0, crc = 0;
          stream.on('data', (chunk: Buffer) => { size += chunk.length; crc = CRC32.buf(chunk,crc); if (size > entry.uncompressedSize || (readManifest && size > 256 * 1024)) { stream.destroy(); fail(); } else if (readManifest) chunks.push(chunk); });
          stream.on('error', fail);
          stream.on('end', () => { if (size !== entry.uncompressedSize || (crc >>> 0) !== entry.crc32) return fail(); if (readManifest) manifest = Buffer.concat(chunks).toString('utf8'); if (!settled) zip.readEntry(); });
        });
      });
      zip.on('end', () => {
        if (settled) return;
        const doc = OOXML[extension];
        if (!entries || (doc && (!manifest || !names.has(doc.entry) || !validManifest(manifest,doc)))) return fail();
        settled = true; resolve();
      });
      zip.readEntry();
    });
  });
}

/** Legacy Office files must parse as compound files and contain the expected document stream. */
export function validateCompoundDocument(bytes: Buffer, extension: string): void {
  try {
    const document = CFB.read(bytes, { type: 'buffer', WTF: true });
    const candidates: Record<string, string[]> = { '.doc': ['WordDocument'], '.xls': ['Workbook', 'Book'], '.ppt': ['PowerPoint Document'] };
    if (!candidates[extension]?.some(name => CFB.find(document, name))) throw new Error('Missing document stream');
  } catch { throw containerError(); }
}
