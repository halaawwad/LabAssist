/**
 * Offline replay of live OpenAI attempt 5 from its complete saved checkpoint, through the real student
 * Generate button, API, job worker, OpenAI provider, durable budget ledger, PostgreSQL, production
 * Three.js rendering, lab and catalog reuse. The saved real extraction, real pin-mapping evidence
 * (readings a and b) and real first review are reused, never re-requested. Review 2 was never
 * requested live: it is answered by an explicitly synthetic PASS. Any other OpenAI request fails.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync, copyFileSync, openSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as argon2 from 'argon2';
import { chromium } from 'playwright-core';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { Database } from '../../src/database/database.service';

const replay = JSON.parse(readFileSync(resolve('test/fixtures/openai-bme280-attempt5-checkpoint.json'), 'utf8'));
import { normalizedIdentity } from '../../src/generated-catalog/catalog-identity';
const SNAPSHOT = resolve(process.env.OPENAI_REPLAY_EVIDENCE_DIRECTORY ?? '../../.local/openai-manual-test/evidence', `${replay.evidenceSnapshot}.json`);
async function port(): Promise<number> { const server = createServer(); await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); const value = (server.address() as { port: number }).port; await new Promise<void>((r, j) => server.close(e => e ? j(e) : r())); return value; }
/** Local stand-in for api.openai.com that serves the saved responses in Responses API format. */
function replayOpenAi() {
  const calls: string[] = [];
  const pass = { identity: 'MATCH', shape: 'Synthetic offline PASS', inventory: 'ok', placement: 'ok', connectors: 'ok', materials: 'ok', markings: 'ok', uncertainty: 'synthetic second review (not a live response)', verdict: 'PASS', issues: [], corrections: [] };
  // Token usage of attempt 5's real review, as a realistic size for the synthetic second review.
  const usage = [29841, 3083];
  const respond = (url: string, body: any) => {
    if (!String(body.instructions ?? '').includes('Independently compare') || body.tools) throw new Error(`Unexpected OpenAI request: a saved stage was requested again (${url})`);
    if (url.endsWith('/input_tokens')) return { object: 'response.input_tokens', input_tokens: usage[0] };
    calls.push('review-2');
    return { status: 'completed', usage: { input_tokens: usage[0], output_tokens: usage[1] }, output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(pass) }] }] };
  };
  return { calls, respond };
}

it('resumes attempt 5 from its saved checkpoint through the student Generate button, verifies, publishes and reuses the component', async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const saved = { ...process.env };
  const evidenceDir = mkdtempSync(join(tmpdir(), 'openai-replay-evidence-'));
  copyFileSync(SNAPSHOT, join(evidenceDir, `${replay.evidenceSnapshot}.json`));
  if (replay.checkpoint.evidenceSnapshotId !== replay.evidenceSnapshot) throw new Error('Fixture snapshot mismatch');
  const budgetId = `replay_${Date.now()}`;
  Object.assign(process.env, { OPENAI_API_KEY: 'replay-placeholder-not-a-key', GEMINI_API_KEY: '', TAVILY_API_KEY: '', GROQ_API_KEY: '', MAIL_ENCRYPTION_KEY: 'a'.repeat(64), COMPONENT_AI_PROVIDER: 'openai', COMPONENT_DISCOVERY_PROVIDER: 'openai', COMPONENT_DISABLE_DISCOVERY: '1', COMPONENT_OPENAI_MODEL: 'gpt-6.2-sol', COMPONENT_OPENAI_PAID_REQUESTS_ENABLED: '1', COMPONENT_OPENAI_COUNTING_APPROVED: '1', COMPONENT_OPENAI_BUDGET_ID: budgetId, COMPONENT_OPENAI_BUDGET_USD: '1.00', COMPONENT_OPENAI_PIN_MAPPING_READINGS: '2', COMPONENT_OPENAI_MAX_CORRECTIONS: '1', COMPONENT_EVIDENCE_DIRECTORY: evidenceDir, COMPONENT_CANDIDATE_DIRECTORY: mkdtempSync(join(tmpdir(), 'openai-replay-candidates-')) });
  const name = 'Adafruit BME280 2652', out = resolve('../../temp/generation-attempt5-replay'); mkdirSync(out, { recursive: true });
  const openai = replayOpenAi(), realFetch = global.fetch;
  global.fetch = (async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input.url;
    if (new URL(url).hostname === 'api.openai.com') return new Response(JSON.stringify(openai.respond(url, JSON.parse(init.body))), { status: 200 });
    return realFetch(input, init);
  }) as any;
  const frontendPort = await port(), apiPort = await port(), origin = `http://127.0.0.1:${frontendPort}`, api = `http://127.0.0.1:${apiPort}`;
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(module.createNestApplication({ logger: false }), { origins: [origin], logRequest: () => {} });
  let frontend: ChildProcess | undefined; const browser = await chromium.launch({ headless: true, executablePath: process.env.COMPONENT_CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    await app.listen(apiPort, '127.0.0.1'); const db = app.get(Database);
    await db.$executeRaw`INSERT INTO labassist_student.catalog_categories(id,name_en,name_ar,sort_order) SELECT 'parts','Parts','Parts',COALESCE(MAX(sort_order),0)+1 FROM labassist_student.catalog_categories ON CONFLICT(id) DO NOTHING`;
    let head = await db.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.accounts WHERE role='DEPARTMENT_HEAD' AND status='ACTIVE' LIMIT 1`;
    if (!head.length) { const hash = await argon2.hash(randomUUID()); head = await db.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,status,password_hash,activated_at) VALUES('DEPARTMENT_HEAD','UI test head','generation-ui-head@najah.edu','0','ACTIVE',${hash},now()) RETURNING id`; }
    const password = `Test-${randomUUID()}`, hash = await argon2.hash(password);
    const student = async (label: string) => { const number = String(Math.floor(10000000 + Math.random() * 89999999)); const row = await db.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.accounts(role,full_name,university_number,email,status,password_hash,activated_at,created_by) VALUES('STUDENT',${label},${number},${'s' + number + '@stu.najah.edu'},'ACTIVE',${hash},now(),${head[0]!.id}::uuid) RETURNING id`; return { id: row[0]!.id, email: `s${number}@stu.najah.edu` }; };
    const [first, peer] = [await student('BME280 student'), await student('BME280 peer')];
    const supervisor = await db.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.accounts(role,full_name,email,employee_number,status,password_hash,activated_at,created_by) SELECT 'SUPERVISOR','Generation supervisor',${'generation-' + randomUUID() + '@najah.edu'},n::text,'ACTIVE',${hash},now(),${head[0]!.id}::uuid FROM generate_series(1000,9999) n WHERE NOT EXISTS(SELECT 1 FROM labassist_student.accounts WHERE employee_number=n::text) LIMIT 1 RETURNING id`;
    const term = await db.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.academic_terms(name,starts_on,ends_on) VALUES(${'Generation ' + randomUUID()},current_date-3,current_date+30) RETURNING id`;
    await db.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id) VALUES(${term[0]!.id}::uuid)`;
    await db.$transaction(async tx => {
      for (const member of [first, peer]) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${member.id}::uuid,${term[0]!.id}::uuid)`;
      const project = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.projects(term_id,name,formed_by) VALUES(${term[0]!.id}::uuid,'BME280 project',${head[0]!.id}::uuid) RETURNING id`;
      await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES(${project[0]!.id}::uuid,${supervisor[0]!.id}::uuid)`;
      for (const member of [first, peer]) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id,supervisor_id) VALUES(${project[0]!.id}::uuid,${term[0]!.id}::uuid,${member.id}::uuid,${supervisor[0]!.id}::uuid)`;
    });
    const login = async (email: string) => { const response = await fetch(`${api}/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'STUDENT', identifier: email, password }) }); if (!response.ok) throw new Error(`Login failed: ${response.status}`); return response.json() as Promise<{ refreshToken: string; accessToken: string }>; };
    // The failed attempt-5 job with its complete saved checkpoint, as the live run left it.
    await db.$executeRaw`INSERT INTO labassist_student.component_generation_jobs(id,identity_key,requested_name,evidence_snapshot_id,checkpoint,requested_by,state,stage,error) VALUES(gen_random_uuid(),${normalizedIdentity(name)},${name},${replay.evidenceSnapshot},${JSON.stringify(replay.checkpoint)}::jsonb,${first.id}::uuid,'FAILED','failed','Component generation could not be completed.')`;
    const session = await login(first.email);
    const front = resolve('../../frontend/student');
    frontend = spawn(process.execPath, [resolve(front, 'node_modules/vite/bin/vite.js'), 'dev', '--host', '127.0.0.1', '--port', String(frontendPort), '--strictPort'], { cwd: front, env: { ...process.env, VITE_API_URL: `${api}/v1`, VITE_LABASSIST_API_URL: api, VITE_AUTH_MODE: 'api', VITE_LAB_E2E: '1' }, stdio: ['ignore', openSync(resolve(out, 'frontend.log'), 'w'), openSync(resolve(out, 'frontend.log'), 'a')] });
    let ready = false, lastStatus = 'none'; for (let i = 0; i < 600; i++) { try { const response = await fetch(origin); lastStatus = String(response.status); if (response.ok) { ready = true; break; } } catch (error) { lastStatus = String(error); } await new Promise(r => setTimeout(r, 200)); } if (!ready) throw new Error(`Student frontend did not start: ${lastStatus}`);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); await page.addInitScript(token => { if (!sessionStorage.getItem('labassist.web.refresh.v1')) sessionStorage.setItem('labassist.web.refresh.v1', token); }, session.refreshToken);
    // A cold Vite server re-optimises dependencies on first use and reloads; warm both routes first.
    for (const route of ['/lab', '/catalog', '/lab', '/catalog']) { await page.goto(`${origin}${route}`, { waitUntil: 'networkidle', timeout: 120000 }).catch(() => {}); await page.waitForTimeout(1500); }
    for (let attempt = 0; ; attempt++) {
      try {
        await page.goto(`${origin}/catalog`, { waitUntil: 'networkidle', timeout: 90000 });
        await page.getByRole('button', { name: /Browse all components/ }).click({ timeout: 30000, noWaitAfter: true });
        await page.getByLabel('Search components').waitFor({ timeout: 15000 });
        break;
      } catch (error) { if (attempt >= 3) throw error; }
    }
    await page.getByLabel('Search components').fill(name);
    await page.getByRole('button', { name: 'Request component' }).click({ timeout: 30000, noWaitAfter: true });
    try { await page.getByRole('button', { name: 'Add to 3D Lab', exact: true }).click({ timeout: 240000 }); await page.waitForURL('**/lab**', { timeout: 30000 }); }
    catch (error) {
      const jobs = await db.$queryRaw<any[]>`SELECT state FROM labassist_student.component_generation_jobs ORDER BY created_at DESC LIMIT 1`.catch(() => []);
      const attempts = await db.$queryRaw<any[]>`SELECT diagnostics->'failure' AS failure, diagnostics->'pinMapping' AS mapping, diagnostics->'electricalReadiness' AS electrical FROM labassist_student.component_generation_attempts ORDER BY started_at DESC LIMIT 1`.catch(() => []);
      await page.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
      writeFileSync(resolve(out, 'failure.json'), JSON.stringify({ calls: openai.calls, jobs, attempts, pageError: String(error), pageText: await page.locator('body').innerText().catch(() => '') }, null, 1));
      throw new Error(`Generation UI did not complete (calls ${openai.calls.join(',')}): ${String(error)}; ${JSON.stringify(attempts[0] ?? {}).slice(0, 1500)}`);
    }
    expect(openai.calls).toEqual(['review-2']);
    const rows = await db.$queryRaw<{ key: string; definition: any }[]>`SELECT p.key, m.definition FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.name_en=${name}`;
    expect(rows).toHaveLength(1);
    const definition = rows[0]!.definition, engineering = definition.engineering;
    writeFileSync(resolve(out, 'definition.json'), JSON.stringify({ ...definition, id: rows[0]!.key }));
    expect(definition.verification).toBe('VISUALLY_VERIFIED');
    expect(definition.pinMapping.associations.map((a: any) => a.name).sort()).toEqual(['3Vo', 'CS', 'GND', 'SCK', 'SDI', 'SDO', 'VIN']);
    const wireable = engineering.terminals.filter((t: any) => t.wireable);
    expect(wireable.map((t: any) => t.name).sort()).toEqual(['3Vo', 'CS', 'GND', 'SCK', 'SDI', 'SDO', 'VIN']);
    expect(wireable.every((t: any) => t.terminalType === 'pad' && t.electricalEvidence.status === 'DOCUMENTED')).toBe(true);
    // Budget ledger: every stage reserved once, settled, and the total equals the settlements.
    const ledger = await db.$queryRaw<{ stage: string; state: string; settled: bigint }[]>`SELECT stage, state, settled_microusd AS settled FROM labassist_student.component_openai_requests WHERE budget_id=${budgetId} ORDER BY created_at`;
    expect(ledger.map(r => [r.stage, r.state])).toEqual([['review-2', 'COMPLETED']]);
    const [attempt] = await db.$queryRaw<{ diagnostics: any }[]>`SELECT diagnostics FROM labassist_student.component_generation_attempts ORDER BY started_at DESC LIMIT 1`;
    writeFileSync(resolve(out, 'attempt-diagnostics.json'), JSON.stringify({ rejectedCorrections: attempt!.diagnostics.rejectedCorrections, dimensionEvidence: attempt!.diagnostics.dimensionEvidence, electrical: attempt!.diagnostics.electricalReadiness }, null, 1));
    expect((attempt!.diagnostics.rejectedCorrections ?? []).every((r: any) => r.correction.part === 5)).toBe(true);
    const [budget] = await db.$queryRaw<{ reserved: bigint }[]>`SELECT reserved_microusd AS reserved FROM labassist_student.component_openai_budgets WHERE id=${budgetId}`;
    expect(Number(budget!.reserved)).toBe(ledger.reduce((s, r) => s + Number(r.settled), 0));
    writeFileSync(resolve(out, 'ledger.json'), JSON.stringify({ ledger: ledger.map(r => ({ ...r, settled: Number(r.settled) })), totalMicrousd: Number(budget!.reserved) }, null, 1));
    // Lab: render, move, rotate, wire, save and reopen.
    await page.locator('.hardware-lab canvas').first().waitFor({ timeout: 30000 });
    await page.waitForFunction(() => !!(globalThis as any).__labAcceptance?.data().parts.length);
    await page.waitForTimeout(500); await page.screenshot({ path: resolve(out, 'lab-generated.png') });
    const initial = await page.evaluate(() => (globalThis as any).__labAcceptance.data());
    const candidate = initial.parts.find((p: any) => p.type.startsWith('generated-')); expect(candidate).toBeTruthy();
    const box = await page.locator('.hardware-lab canvas').first().boundingBox(); if (!box) throw new Error('Lab canvas has no bounds');
    // Move and rotate first (the board is small; a later drag could start on a contact).
    const center = await page.evaluate(id => (globalThis as any).__labAcceptance.center(id), candidate.id);
    // Automatic placement can put the small board partly under another part: grab an uncovered point.
    let moved = false;
    for (const [dx, dy] of [[0, 0], [12, 2], [16, 6], [8, 8], [20, 0]]) {
      await page.mouse.move(box.x + center.x + dx, box.y + center.y + dy); await page.mouse.down(); await page.mouse.move(box.x + center.x + dx + 100, box.y + center.y + dy + 45, { steps: 10 }); await page.mouse.up();
      moved = await page.waitForFunction(([id, x, z]) => { const p = (globalThis as any).__labAcceptance.data().parts.find((item: any) => item.id === id); return p && (p.x !== x || p.z !== z); }, [candidate.id, candidate.x, candidate.z], { timeout: 3000 }).then(() => true, () => false);
      if (moved) break;
    }
    expect(moved).toBe(true);
    await page.getByRole('button', { name: 'Rotate', exact: true }).click();
    await page.waitForFunction(id => (globalThis as any).__labAcceptance.data().parts.find((p: any) => p.id === id)?.rot === 1, candidate.id);
    const existing = initial.parts.find((p: any) => p.type === 'resistor-220'); expect(existing).toBeTruthy();
    await page.getByLabel('Wire type').first().selectOption('power');
    const points = await page.evaluate(([a, b]) => [(globalThis as any).__labAcceptance.pin({ partId: a, pin: 0 }), (globalThis as any).__labAcceptance.pin({ partId: b, pin: 0 })], [candidate.id, existing.id]);
    await page.mouse.move(box.x + points[0].x, box.y + points[0].y); await page.mouse.down(); await page.mouse.move(box.x + points[1].x, box.y + points[1].y, { steps: 12 }); await page.mouse.up();
    await page.waitForFunction(count => (globalThis as any).__labAcceptance.data().wires.length === count + 1, initial.wires.length, { timeout: 10000 });
    await page.waitForTimeout(250);
    expect((await page.evaluate(() => (globalThis as any).__labAcceptance.wireGaps())).flat().every((n: number) => n < 0.0001)).toBe(true);
    await page.screenshot({ path: resolve(out, 'lab-wired.png') });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.goto(`${origin}/lab`);
    await page.waitForFunction(count => (globalThis as any).__labAcceptance?.data().wires.length === count + 1, initial.wires.length, { timeout: 30000 });
    expect((await page.evaluate(() => (globalThis as any).__labAcceptance.wireGaps())).flat().every((n: number) => n < 0.0001)).toBe(true);
    // Another student reuses the shared catalog model without any provider request.
    const peerSession = await login(peer.email);
    const request = await fetch(`${api}/v1/catalog/generation-jobs`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${peerSession.accessToken}` }, body: JSON.stringify({ name }) });
    expect(request.ok).toBe(true); const { jobId } = await request.json() as { jobId: string };
    let reused: any; for (let i = 0; i < 100; i++) { const response = await fetch(`${api}/v1/catalog/generation-jobs/${jobId}`, { headers: { authorization: `Bearer ${peerSession.accessToken}` } }); reused = await response.json(); if (reused.state === 'COMPLETED') break; await new Promise(r => setTimeout(r, 100)); }
    expect(reused).toMatchObject({ state: 'COMPLETED', key: rows[0]!.key, generated: false });
    expect(openai.calls).toHaveLength(1);
  } finally { global.fetch = realFetch; frontend?.kill(); await browser.close(); await app.close(); jest.restoreAllMocks(); for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
}, 900000);
