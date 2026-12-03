import { expect, it } from 'vitest';
import { projectToday, validTaskDeadline } from '../../../shared/project-work/task-dates';
it('uses the project timezone across the UTC midnight boundary', () => {
  expect(projectToday(new Date('2026-12-02T22:30:00Z'))).toBe('2026-12-03');
});
it('accepts optional, today and future deadlines; rejects past and invalid dates', () => {
  for (const date of ['', '2026-12-02', '2026-12-03']) expect(validTaskDeadline(date, '2026-12-02')).toBe(true);
  for (const date of ['2004-01-05', '2026-12-01', 'tomorrow', '2027-02-30', '2027-13-01']) expect(validTaskDeadline(date, '2026-12-02')).toBe(false);
});
