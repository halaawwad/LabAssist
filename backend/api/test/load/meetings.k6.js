import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

// Sprint 5 meetings load and conflict test. Targets a separately started API and a disposable fixture only.
// Fixture JSON: { "supervisor": { "role": "SUPERVISOR", "identifier": "<employee number>", "password": "..." }, "projectId": "<uuid of a supervised project>" }
const base = __ENV.API_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost):3199\/v1$/.test(base || '') || __ENV.DISPOSABLE_TEST !== 'yes')
  throw Error('Dedicated local API on port 3199 and DISPOSABLE_TEST=yes are required');
const fixture = JSON.parse(open(__ENV.MEETINGS_FIXTURE));
if (fixture.supervisor?.role !== 'SUPERVISOR' || !fixture.supervisor?.identifier || !fixture.projectId) throw Error('Fixture must contain a supervisor login and a supervised projectId');
const created = new Counter('meeting_slot_winners');
const conflicts = new Counter('meeting_slot_conflicts');
export const options = {
  scenarios: {
    read: { executor: 'shared-iterations', exec: 'readCalendar', vus: 20, iterations: 200, maxDuration: '2m' },
    reserve: { executor: 'per-vu-iterations', exec: 'reserveSameSlot', vus: 10, iterations: 1, maxDuration: '1m' },
  },
  thresholds: { checks: ['rate==1'], meeting_slot_winners: ['count==1'], meeting_slot_conflicts: ['count==9'], http_req_duration: ['p(95)<1500'] },
};
const headers = token => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
export function setup() {
  const login = http.post(`${base}/auth/login`, JSON.stringify(fixture.supervisor), { headers: { 'Content-Type': 'application/json' } });
  if (login.status !== 201 || !login.json('accessToken')) throw Error('Fixture supervisor login failed');
  const start = new Date(Date.now() + 30 * 86400000); start.setUTCMinutes(0, 0, 0);
  return { token: login.json('accessToken'), startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3600000).toISOString() };
}
export function readCalendar(data) {
  const list = http.get(`${base}/meetings`, { headers: headers(data.token) });
  const requests = http.get(`${base}/meeting-requests`, { headers: headers(data.token) });
  check(list, { 'meetings listed': r => r.status === 200 });
  check(requests, { 'requests listed': r => r.status === 200 });
}
export function reserveSameSlot(data) {
  const id = http.get(`${base}/communication/request-id`, { headers: headers(data.token) }).json('id');
  const response = http.post(`${base}/meetings`, JSON.stringify({ requestId: id, projectId: fixture.projectId, title: `Load ${exec.vu.idInTest}`, agenda: '', type: 'SUPERVISOR_OFFICE', startsAt: data.startsAt, endsAt: data.endsAt }), { headers: headers(data.token) });
  if (response.status === 201) created.add(1);
  if (response.status === 409) conflicts.add(1);
  check(response, { 'one reservation or a conflict': r => r.status === 201 || r.status === 409 });
}
