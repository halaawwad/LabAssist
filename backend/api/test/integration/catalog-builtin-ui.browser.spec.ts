/**
 * Unified catalog through the real student UI: a built-in component (HC-SR04) is found by catalog search,
 * added to the 3D Lab, wired with a male-female jumper to the Arduino, saved and reopened. No generation,
 * no AI request (OpenAI is unreachable in this test).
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

it('finds a built-in component by search and places, wires, saves and reopens it in the lab without any generation', async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const saved = { ...process.env };
  const evidenceDir = mkdtempSync(join(tmpdir(), 'openai-replay-evidence-'));
  copyFileSync(SNAPSHOT, join(evidenceDir, `${replay.evidenceSnapshot}.json`));
  const budgetId = `replay_${Date.now()}`;
  Object.assign(process.env, { OPENAI_API_KEY: 'replay-placeholder-not-a-key', GEMINI_API_KEY: '', TAVILY_API_KEY: '', GROQ_API_KEY: '', MAIL_ENCRYPTION_KEY: 'a'.repeat(64), COMPONENT_AI_PROVIDER: 'openai', COMPONENT_DISCOVERY_PROVIDER: 'openai', COMPONENT_DISABLE_DISCOVERY: '1', COMPONENT_OPENAI_MODEL: 'gpt-6.2-sol', COMPONENT_OPENAI_PAID_REQUESTS_ENABLED: '1', COMPONENT_OPENAI_COUNTING_APPROVED: '1', COMPONENT_OPENAI_BUDGET_ID: budgetId, COMPONENT_OPENAI_BUDGET_USD: '1.00', COMPONENT_OPENAI_PIN_MAPPING_READINGS: '2', COMPONENT_OPENAI_MAX_CORRECTIONS: '1', COMPONENT_EVIDENCE_DIRECTORY: evidenceDir, COMPONENT_CANDIDATE_DIRECTORY: mkdtempSync(join(tmpdir(), 'openai-replay-candidates-')) });
  const name = 'DFRobot Capacitive Soil Moisture Sensor SEN0193', out = resolve('../../temp/catalog-builtin-ui'); mkdirSync(out, { recursive: true });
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
    await page.getByLabel('Search components').fill('HC-SR04');
    // The built-in part is found by search itself: no Request component, no generation.
    const card = page.locator('article').filter({ hasText: 'HC-SR04 Ultrasonic Sensor' }).first();
    await card.waitFor({ timeout: 30000 });
    await card.getByRole('button', { name: /Add to 3D Lab/ }).click();
    await page.waitForURL('**/lab**', { timeout: 30000 });
    await page.locator('.hardware-lab canvas').first().waitFor({ timeout: 30000 });
    await page.waitForFunction(() => !!(globalThis as any).__labAcceptance?.data().parts.some((p: any) => p.type === 'hc-sr04'), undefined, { timeout: 30000 });
    const initial = await page.evaluate(() => (globalThis as any).__labAcceptance.data());
    const sensor = initial.parts.find((p: any) => p.type === 'hc-sr04'), board = initial.parts.find((p: any) => p.type === 'arduino-uno');
    expect(sensor && board).toBeTruthy();
    const box = await page.locator('.hardware-lab canvas').first().boundingBox(); if (!box) throw new Error('Lab canvas has no bounds');
    // Arduino female socket -> HC-SR04 male header: a male-female jumper, as on the bench.
    await page.getByLabel('Wire type').first().selectOption('jumper-mf');
    const points = await page.evaluate(([a, b]) => [(globalThis as any).__labAcceptance.pin({ partId: a, pin: 0 }), (globalThis as any).__labAcceptance.pin({ partId: b, pin: 0 })], [board.id, sensor.id]);
    await page.mouse.move(box.x + points[0].x, box.y + points[0].y); await page.mouse.down(); await page.mouse.move(box.x + points[1].x, box.y + points[1].y, { steps: 12 }); await page.mouse.up();
    await page.waitForFunction(count => (globalThis as any).__labAcceptance.data().wires.length === count + 1, initial.wires.length, { timeout: 10000 });
    expect((await page.evaluate(() => (globalThis as any).__labAcceptance.wireGaps())).flat().every((n: number) => n < 0.0001)).toBe(true);
    await page.screenshot({ path: resolve(out, 'lab-hcsr04-wired.png') });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForTimeout(500);
    await page.goto(`${origin}/lab`);
    await page.waitForFunction(count => (globalThis as any).__labAcceptance?.data().wires.length === count + 1, initial.wires.length, { timeout: 30000 });
    expect((await page.evaluate(() => (globalThis as any).__labAcceptance.data())).parts.some((p: any) => p.type === 'hc-sr04')).toBe(true);
    expect(openai.calls).toEqual([]);
  } finally { global.fetch = realFetch; frontend?.kill(); await browser.close(); await app.close(); jest.restoreAllMocks(); for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
}, 900000);
