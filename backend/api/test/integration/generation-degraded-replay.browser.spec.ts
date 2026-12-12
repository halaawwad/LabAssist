/**
 * Best-effort generation through the real student UI when the AI provider is unreachable: the saved
 * discovery evidence of the failed live SEN0193 request is reused, every OpenAI request fails locally,
 * and the student still receives a clearly labelled provisional model sized from the datasheet,
 * which can be placed, moved, rotated, saved and reopened in the lab. No paid request is possible.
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
import * as pdf from '../../src/generated-catalog/pdf-evidence';
import { execFileSync } from 'node:child_process';
/** PDF.js needs native dynamic import, which Jest's VM lacks: run the real extractor in plain Node. */
function extractInNode(documents: unknown, deadline: number) {
  const dir = mkdtempSync(join(tmpdir(), 'pdf-sections-')), input = join(dir, 'documents.json'), output = join(dir, 'sections.json');
  writeFileSync(input, JSON.stringify(documents));
  const script = `const fs=require('fs');require(${JSON.stringify(resolve('src/generated-catalog/pdf-evidence.ts'))}).extractPdfSections(JSON.parse(fs.readFileSync(${JSON.stringify(input)},'utf8')),Date.now()+${Math.max(1000, deadline - Date.now())}).then(s=>fs.writeFileSync(${JSON.stringify(output)},JSON.stringify(s)))`;
  execFileSync(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', script], { env: { ...process.env, NODE_OPTIONS: '', TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs","moduleResolution":"node"}' }, timeout: 60000 });
  return JSON.parse(readFileSync(output, 'utf8'));
}

const replay = { evidenceSnapshot: 'ce9512c49e18bd4632334abc1fc5865ae1208dc6d740add88796528d9222a419' };
import { normalizedIdentity } from '../../src/generated-catalog/catalog-identity';
const SNAPSHOT = resolve(process.env.OPENAI_REPLAY_EVIDENCE_DIRECTORY ?? '../../.local/openai-manual-test/evidence', `${replay.evidenceSnapshot}.json`);
async function port(): Promise<number> { const server = createServer(); await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); const value = (server.address() as { port: number }).port; await new Promise<void>((r, j) => server.close(e => e ? j(e) : r())); return value; }
/** Local stand-in for api.openai.com that serves the saved responses in Responses API format. */
function replayOpenAi() {
  const calls: string[] = [];
  const respond = (url: string, _body: any) => { calls.push(url); throw new Error(`OpenAI unreachable in this test (${url})`); };
  return { calls, respond };
}

it('delivers a labelled provisional model through the student UI when the AI provider is unreachable', async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const saved = { ...process.env };
  const evidenceDir = mkdtempSync(join(tmpdir(), 'openai-replay-evidence-'));
  copyFileSync(SNAPSHOT, join(evidenceDir, `${replay.evidenceSnapshot}.json`));
  const budgetId = `replay_${Date.now()}`;
  Object.assign(process.env, { OPENAI_API_KEY: 'replay-placeholder-not-a-key', GEMINI_API_KEY: '', TAVILY_API_KEY: '', GROQ_API_KEY: '', MAIL_ENCRYPTION_KEY: 'a'.repeat(64), COMPONENT_AI_PROVIDER: 'openai', COMPONENT_DISCOVERY_PROVIDER: 'openai', COMPONENT_DISABLE_DISCOVERY: '1', COMPONENT_OPENAI_MODEL: 'gpt-6.2-sol', COMPONENT_OPENAI_PAID_REQUESTS_ENABLED: '1', COMPONENT_OPENAI_COUNTING_APPROVED: '1', COMPONENT_OPENAI_BUDGET_ID: budgetId, COMPONENT_OPENAI_BUDGET_USD: '1.00', COMPONENT_OPENAI_PIN_MAPPING_READINGS: '2', COMPONENT_OPENAI_MAX_CORRECTIONS: '1', COMPONENT_EVIDENCE_DIRECTORY: evidenceDir, COMPONENT_CANDIDATE_DIRECTORY: mkdtempSync(join(tmpdir(), 'openai-replay-candidates-')) });
  const name = 'DFRobot Capacitive Soil Moisture Sensor SEN0193', out = resolve('../../temp/generation-degraded-replay'); mkdirSync(out, { recursive: true });
  const openai = replayOpenAi(), realFetch = global.fetch;
  jest.spyOn(pdf, 'extractPdfSections').mockImplementation(async (documents, deadline) => extractInNode(documents, deadline ?? Date.now() + 20000));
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
    try { await page.getByRole('button', { name: /Open .*model in 3D Lab/i }).click({ timeout: 240000 }); await page.waitForURL('**/lab**', { timeout: 30000 }); }
    catch {
      const jobs = await db.$queryRaw<any[]>`SELECT state, error_code, diagnostics FROM labassist_student.component_generation_jobs ORDER BY created_at DESC LIMIT 1`.catch(() => []);
      const attempts = await db.$queryRaw<any[]>`SELECT diagnostics->'failure' AS failure, diagnostics->'pinMapping' AS mapping, diagnostics->'electricalReadiness' AS electrical FROM labassist_student.component_generation_attempts ORDER BY started_at DESC LIMIT 1`.catch(() => []);
      writeFileSync(resolve(out, 'failure.json'), JSON.stringify({ calls: openai.calls, jobs, attempts }, null, 1));
      throw new Error(`Generation UI did not complete (calls ${openai.calls.join(',')}): ${JSON.stringify(attempts[0] ?? {}).slice(0, 1500)}`);
    }
    // OpenAI was unreachable: every request failed locally, nothing was answered or billed.
    const rows = await db.$queryRaw<{ key: string; definition: any }[]>`SELECT p.key, m.definition FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.name_en=${name}`;
    expect(rows).toHaveLength(1);
    const definition = rows[0]!.definition;
    writeFileSync(resolve(out, 'definition.json'), JSON.stringify({ ...definition, id: rows[0]!.key }));
    expect(definition.verification).toBe('PROVISIONAL'); expect(definition.pins).toEqual([]); expect(definition.engineering).toBeUndefined();
    // Size read from the saved datasheet's specification page (3.86 x 0.905 in), disclosed as such.
    expect(definition.spec.physical.dimensionsMm.width).toBeCloseTo(98.04, 1); expect(definition.spec.physical.dimensionsMm.depth).toBeCloseTo(22.99, 1);
    expect(definition.generation.missingInformation.join(' ')).toMatch(/Provisional representation.*Overall size from documentation/);
    const completed = await db.$queryRaw<any[]>`SELECT stage FROM labassist_student.component_openai_requests WHERE budget_id=${budgetId} AND state='COMPLETED'`;
    expect(completed).toEqual([]);
    // Lab: render, move, rotate, save and reopen (no terminals are offered).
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
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForTimeout(500);
    await page.goto(`${origin}/lab`);
    await page.waitForFunction(id => (globalThis as any).__labAcceptance?.data().parts.find((p: any) => p.id === id)?.rot === 1, candidate.id, { timeout: 30000 });
    await page.screenshot({ path: resolve(out, 'lab-reopened.png') });
  } finally { global.fetch = realFetch; frontend?.kill(); await browser.close(); await app.close(); jest.restoreAllMocks(); for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
}, 900000);
