/** Provider reading of pin-mapping evidence; the evidence rules it applies stay in pin-mapping-evidence. */
import { checked, generateStructured, type AiClient } from '../suggest/aiEngine';
import type { SourceEntry } from './engineering-model';
import { parseMappingReading, PIN_MAPPING_SYSTEM, pinMappingSchema } from './pin-mapping-evidence';

/** One independent structured reading of the evidence; returns null on an invalid response. */
export async function readPinMapping(input: { name: string; reading: string; raw: unknown; sources: SourceEntry[]; documentaryText: Record<number, string>; images: { sourceIndex: number; mimeType: string; data: string; sha256: string }[]; pages: { sourceIndex: number; page: number; text: string; imageData?: string }[]; client: AiClient; model: string; apiKey: string; timeoutMs: number }) {
  const d = input.raw as any;
  const parts = (Array.isArray(d?.parts) ? d.parts : []).map((p: any, index: number) => ({ index, type: p?.type, builder: d.buildPlan?.find((o: any) => o.part === index)?.builder, size: p?.size, position: p?.position, rotation: p?.rotation, rows: p?.rows, columns: p?.columns, holes: Array.isArray(p?.cutouts) ? p.cutouts.map((c: any, i: number) => ({ index: i, position: c?.position, diameter: c?.diameter })) : undefined }));
  const content: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [{ text: `Identity: ${input.name.replace(/[<>]/g, ' ')}\nCandidate revision: ${String(d?.revision ?? 'unmarked').replace(/[<>]/g, ' ')} (use exactly this name for evidence showing the same board: same outline, holes and connectors)\nCandidate parts (untrusted data, mm, Y up): ${JSON.stringify(parts)}\nDocumented pin names (untrusted): ${JSON.stringify((d?.pins ?? []).map((p: any) => p?.name))}` }];
  for (const page of input.pages) { content.push({ text: `Source ${page.sourceIndex}, PDF page ${page.page} text (untrusted):\n<untrusted_source>\n${page.text.slice(0, 6000).replace(/[<>]/g, ' ')}\n</untrusted_source>` }); if (page.imageData) content.push({ inlineData: { mimeType: 'image/png', data: page.imageData } }); }
  for (const [index, text] of Object.entries(input.documentaryText)) if (!input.pages.some(page => page.sourceIndex === Number(index))) content.push({ text: `Source ${index} text (untrusted):\n<untrusted_source>\n${text.slice(0, 6000).replace(/[<>]/g, ' ')}\n</untrusted_source>` });
  for (const image of input.images) { content.push({ text: `Source ${image.sourceIndex}: manufacturer photograph, imageSha256 ${image.sha256}` }); content.push({ inlineData: { mimeType: image.mimeType, data: image.data } }); }
  return generateStructured({ client: input.client, model: input.model, apiKey: input.apiKey, timeoutMs: input.timeoutMs }, {
    feature: 'catalog-pin-mapping', system: PIN_MAPPING_SYSTEM, schema: pinMappingSchema, contents: [{ role: 'user', parts: content }], maxOutputTokens: 2048,
    validate: raw => { const value = parseMappingReading(raw, input.reading); return value ? checked(value, []) : checked<NonNullable<typeof value>>(null, ['Invalid pin mapping reading']); },
  });
}
