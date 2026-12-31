import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isCovered } from '../src/components/supervisor/finalReports/finalReportsHelpers';
import { finalReportsLabels } from '../src/components/supervisor/finalReports/finalReportsLabels';
import { ReviewPanel } from '../src/components/supervisor/finalReports/ReviewPanel';
import { finalReportReviews, type FinalReportReview } from '../src/data/supervisor/finalReportsMockData';

vi.mock('../src/i18n/i18nContext', () => ({ useI18n: () => ({ language: 'en', formatDate: (v: string) => v, formatTime: (v: string) => v }) }));

describe('supervisor confirmations are separate from inferred academic compliance', () => {
  it.each([[], ['problem']])('does not turn a legacy missing list into a confirmation: %j', missing => {
    const review = { criteria: {}, missing } as FinalReportReview;
    expect(isCovered(review, 'problem')).toBe(false);
  });
  it('uses only explicit true confirmations and preserves explicit false', () => {
    const review = { criteria: { problem: true, objectives: false }, missing: [] } as unknown as FinalReportReview;
    expect(isCovered(review, 'problem')).toBe(true);
    expect(isCovered(review, 'objectives')).toBe(false);
    expect(isCovered(review, 'results')).toBe(false);
  });
  it.each(['en', 'ar'] as const)('renders a human checklist count, not an ABET percentage, in %s', language => {
    const original = finalReportReviews[0];
    const review = { ...original, submissions: original.submissions.map(s => ({...s, fileSizeMb: null, pageCount: null})), criteria: { problem: true }, missing: [] };
    const html = renderToStaticMarkup(createElement(ReviewPanel, { review, labels: finalReportsLabels[language], supervisor: { name: 'Test supervisor', photo: null }, readOnly: true, onToggleCriterion: () => {}, onOpenCriterion: () => {}, onSaveFeedback: () => {}, onApprove: () => {}, onRequestRevision: () => {}, onSimulateResubmission: () => {} }));
    expect(html).toContain('1/11');
    expect(html).toContain(finalReportsLabels[language].abetTitle);
    expect(html).toContain(finalReportsLabels[language].missingDetails);
    expect(html).toContain('is-unconfirmed');
    expect(html).toContain(finalReportsLabels[language].pdfMetadataUnavailable);
    expect(html).not.toContain('0 MB');
    expect(html).not.toMatch(/\d+%/);
    expect(html).not.toContain('ABET-Aligned Review');
    expect(html).toContain('disabled');
  });
});
