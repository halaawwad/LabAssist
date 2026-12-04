import { useEffect, useState } from 'react';
import type { CommunicationUser } from '../contracts/communication';

export const PEOPLE_FILTERS = ['all', 'students', 'supervisors', 'staff', 'my-students', 'my-supervisors'] as const;
export const PEOPLE_FILTER_LABELS: Record<(typeof PEOPLE_FILTERS)[number], { en: string; ar: string }> = {
  all: { en: 'Everyone', ar: 'الجميع' },
  students: { en: 'Students', ar: 'الطلاب' },
  supervisors: { en: 'Supervisors', ar: 'المشرفون' },
  staff: { en: 'Staff', ar: 'الموظفون' },
  'my-students': { en: 'My students', ar: 'طلابي' },
  'my-supervisors': { en: 'My supervisors', ar: 'مشرفيّ' },
};

/** Debounced directory search shared by every portal's "new message" and "add member" views. */
export function usePeopleSearch(search: (query: string, filter: string) => Promise<CommunicationUser[]>, enabled: boolean) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [people, setPeople] = useState<CommunicationUser[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const timer = setTimeout(() => {
      search(query, filter).then((rows) => { if (live) { setPeople(rows); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query, filter, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return { query, setQuery, filter, setFilter, people, failed };
}
