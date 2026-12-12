import { LearningReviewService } from '../../src/learning-hub/learning-review.service';
import { isArabicReview, reviewSystem, validateReview } from '../../src/learning-hub/review-rules';

it.each(['FINAL', 'PRESENTATION'] as const)('requests Arabic feedback for %s even when English is requested', async (kind) => {
  const run = jest.fn(async (_scope: unknown, _request: any) => { throw new Error('mock provider stopped'); });
  const service = new LearningReviewService({} as any, { retrieveProject: jest.fn().mockResolvedValue({ chunks: [] }) } as any, { assertAvailable: jest.fn(), run } as any);
  (service as any).scope = jest.fn().mockResolvedValue({ doc: { id: 'd', revision: 1, content: kind === 'FINAL' ? { sections: [{ id: 's', blocks: [{ kind: 'paragraph', text: 'The ESP32 controls the pump.' }] }] } : { slides: [{ title: 'Results', body: 'The ESP32 controls the pump.' }] } }, ws: null });
  await expect(service.review({ id: 'a' } as any, 'p', kind, { expectedRevision: 1, language: 'en' })).rejects.toThrow('mock provider stopped');
  expect(run.mock.calls[0]![1].system).toContain('clear Arabic, followed by English technical terms in parentheses');
  expect(run.mock.calls[0]![1].system).toContain('Copy quotes exactly');
  const validate = run.mock.calls[0]![1].validate;
  const input = { summary: 'هذه مراجعة للمشروع.', alignment: { status: 'UNCERTAIN', explanation: 'يجب التحقق من التوافق.', sourceRefs: [] }, findings: [{ unitId: kind === 'FINAL' ? 's' : 'slide-1', category: 'LANGUAGE', severity: 'LOW', quote: 'ESP32 controls the pump', issue: 'المعلومة تحتاج توضيحاً.', whyItMatters: 'يساعد ذلك على الفهم.', howToAddress: 'تحقق من شرح المعلومة.', sourceRefs: [] }] };
  expect(validate(input)?.findings[0]?.quote).toBe('ESP32 controls the pump');
  expect(validate({ ...input, summary: 'The project needs more detail.' })).toBeNull();
});

it('keeps exact quotations and rejects altered capitalization or whitespace', () => {
  const unit = { id: 's', title: 'Section', slideNumber: null, text: 'ESP32  relay\ncontrols the pump.' };
  const finding = (quote: string) => ({ unitId: 's', category: 'LANGUAGE', severity: 'LOW', quote, issue: 'ملاحظة', whyItMatters: '', howToAddress: 'تحقق', sourceRefs: [] });
  const result = validateReview({ summary: 'ملخص', alignment: {}, findings: [finding('ESP32  relay\ncontrols'), finding('esp32 relay controls')] }, { kind: 'FINAL', units: [unit], sources: [], projectText: '', language: 'ar' })!;
  expect(result.findings.map(f => [f.quote, f.certainty])).toEqual([['ESP32  relay\ncontrols', 'VERIFIED'], ['', 'UNCERTAIN']]);
  expect(reviewSystem('FINAL', 'ar')).toContain('without translating or changing their spelling, punctuation, or whitespace');
});


it('rejects English and English-dominant prose in every feedback field without rejecting technical terms', () => {
  const base = { summary: 'المراجعة تشير إلى مشكلة في الجهد (voltage).', alignment: { status: 'UNCERTAIN' as const, explanation: 'يجب التحقق من توافق المشروع مع ESP32.', sources: [] }, findings: [{ id: 'f', category: 'TECHNICAL' as const, severity: 'HIGH' as const, certainty: 'VERIFIED' as const, basis: 'AI' as const, sectionId: 's', sectionTitle: 'Method', slideNumber: null, quote: 'ESP32 5 V', issue: 'جهد المضخة غير موضح (voltage).', whyItMatters: 'قد يؤثر ذلك على عمل relay.', howToAddress: 'تحقق من الجهد في مصدر الطاقة (power supply).', sources: [] }], removed: 0 };
  expect(isArabicReview(base)).toBe(true);
  expect(isArabicReview({ ...base, summary: 'The voltage is not specified.' })).toBe(false);
  expect(isArabicReview({ ...base, alignment: { ...base.alignment, explanation: 'The project does not match.' } })).toBe(false);
  for (const field of ['issue', 'whyItMatters', 'howToAddress'] as const) {
    expect(isArabicReview({ ...base, findings: [{ ...base.findings[0]!, [field]: 'ملاحظة This explanation is written almost entirely in English.' }] })).toBe(false);
  }
  expect(isArabicReview({ ...base, findings: [{ ...base.findings[0]!, whyItMatters: '' }] })).toBe(false);
});
