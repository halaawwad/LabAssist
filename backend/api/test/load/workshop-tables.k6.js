import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

// This targets a separately started API and dedicated disposable fixture only.
const base = __ENV.API_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost):3199\/v1$/.test(base || '') || __ENV.DISPOSABLE_TEST !== 'yes')
  throw Error('Dedicated local API on port 3199 and DISPOSABLE_TEST=yes are required');
const fixture = JSON.parse(open(__ENV.WORKSHOP_TABLE_FIXTURE));
if (fixture.manager?.role !== 'WORKSHOP_MANAGER' || !fixture.termId || !fixture.tableId || !Array.isArray(fixture.projectIds) || fixture.projectIds.length !== 2 || fixture.projectIds[0] === fixture.projectIds[1])
  throw Error('Fixture must contain a manager, term, empty capacity-one table and two distinct unassigned projects');
const won = new Counter('allocation_winners');
const conflicted = new Counter('allocation_conflicts');
export const options = {
  scenarios: {
    map: { executor: 'shared-iterations', exec: 'readMap', vus: 10, iterations: 30, maxDuration: '1m' },
    allocation: { executor: 'per-vu-iterations', exec: 'allocate', vus: 2, iterations: 1, maxDuration: '1m' },
  },
  thresholds: { checks: ['rate==1'], allocation_winners: ['count==1'], allocation_conflicts: ['count==1'], http_req_duration: ['p(95)<2000'] },
};
const headers = token => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
export function setup() {
  const login = http.post(`${base}/auth/login`, JSON.stringify(fixture.manager), { headers: { 'Content-Type': 'application/json' } });
  if (login.status !== 201 || !login.json('accessToken')) throw Error('Fixture manager login failed');
  const token = login.json('accessToken');
  const map = http.get(`${base}/workshop-tables`, { headers: headers(token) });
  const groups = http.get(`${base}/workshop-tables/projects?termId=${encodeURIComponent(fixture.termId)}`, { headers: headers(token) });
  if (map.status !== 200 || groups.status !== 200) throw Error('Could not inspect disposable fixture');
  const table = map.json().find(row => row.id === fixture.tableId);
  const projects = fixture.projectIds.map(id => groups.json().find(row => row.id === id));
  if (!table || table.capacity !== 1 || table.assignments.length || projects.some(row => !row || row.tableId !== null || row.revision !== -1))
    throw Error('Fixture is not a fresh, empty capacity-one competition');
  return { token, tableId: table.id, projects };
}
export function readMap(data) {
  const response = http.get(`${base}/workshop-tables`, { headers: headers(data.token), tags: { name: 'GET workshop map' } });
  check(response, { 'authorized map is returned': r => r.status === 200 && Array.isArray(r.json()) });
}
export function allocate(data) {
  const response = http.post(`${base}/workshop-tables/assign`, JSON.stringify({ projectId: data.projects[exec.scenario.iterationInTest].id, tableId: data.tableId, expectedRevision: -1 }), {
    headers: headers(data.token), responseCallback: http.expectedStatuses(201, 409), tags: { name: 'POST competing allocation' },
  });
  if (response.status === 201) won.add(1);
  if (response.status === 409) conflicted.add(1);
  check(response, { 'allocation succeeds or reports conflict': r => r.status === 201 || r.status === 409 });
}
export function teardown(data) {
  const response = http.get(`${base}/workshop-tables`, { headers: headers(data.token) });
  check(response, { 'exactly one group is allocated': r => r.status === 200 && r.json().find(row => row.id === data.tableId)?.assignments.length === 1 });
}
