/**
 * Sprint 6 acceptance: the real student Generate button, API, job worker, PostgreSQL,
 * evidence snapshot, local PDF extraction, Three.js rendering, lab validation and catalog
 * reuse, for the Adafruit BME280 (2652) saved evidence. Only provider responses are
 * controlled: each stage is answered from the request it receives (source numbers,
 * image hashes, documentary text), as a model would. No network discovery, no paid calls.
 *
 * The controlled extraction models the revision that the saved evidence documents with a
 * dimensioned drawing (guide PDF page 24, inches): 0.7 x 0.75 in board, mounting holes
 * 0.5 in apart and 0.65 in from the pin edge, seven contacts at 0.1 in pitch, 0.1 in from
 * that edge. Thickness, hole diameters and SMD placement are approximate estimates.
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
import * as ai from '../../src/suggest/aiEngine';
import * as sources from '../../src/generated-catalog/technical-sources';
import * as pdf from '../../src/generated-catalog/pdf-evidence';
import { execFileSync } from 'node:child_process';

const SNAPSHOT_ID = '36bf6109a4b30025b883b4fa87265c700eb01d8ad1a6b7dd73f6e59907dc2417';
const SNAPSHOT = resolve(process.env.BME280_SNAPSHOT_DIRECTORY ?? '../../temp/manual-bme280/evidence', `${SNAPSHOT_ID}.json`);
const IN = 25.4, LABELS = ['VIN', '3Vo', 'GND', 'SCK', 'SDO', 'SDI', 'CS'];
/** PDF.js needs native dynamic import, which Jest's VM lacks: run the real extractor in plain Node. */
function extractInNode(documents: unknown, deadline: number) {
  const dir = mkdtempSync(join(tmpdir(), 'pdf-sections-')), input = join(dir, 'documents.json'), output = join(dir, 'sections.json');
  writeFileSync(input, JSON.stringify(documents));
  const script = `const fs=require('fs');require(${JSON.stringify(resolve('src/generated-catalog/pdf-evidence.ts'))}).extractPdfSections(JSON.parse(fs.readFileSync(${JSON.stringify(input)},'utf8')),Date.now()+${Math.max(1000, deadline - Date.now())}).then(s=>fs.writeFileSync(${JSON.stringify(output)},JSON.stringify(s)))`;
  execFileSync(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', script], { env: { ...process.env, NODE_OPTIONS: '', TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs","moduleResolution":"node"}' }, timeout: 60000 });
  return JSON.parse(readFileSync(output, 'utf8'));
}
async function port(): Promise<number> { const server = createServer(); await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); const value = (server.address() as { port: number }).port; await new Promise<void>((r, j) => server.close(e => e ? j(e) : r())); return value; }
const reply = (value: unknown) => ({ text: JSON.stringify(value), candidates: [{ finishReason: 'STOP' }] });
const requestText = (request: any) => request.contents[0].parts.map((part: any) => part.text ?? '').join('\n');

/** Answers each provider stage from the request it receives. */
function controlledProvider(name: string) {
  const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  const sha = (pattern: RegExp) => snapshot.evidence.images.find((image: any) => pattern.test(image.url)).sha256 as string;
  const fritzing = sha(/BME280_Feather_SPI_original/), stemma = sha(/2652-12\.jpg/);
  let guide = -1, readings = 0, reviews = 0;
  const calls: string[] = [];
  const extraction = (text: string) => {
    guide = Number(/Source (\d+): PDF document \([^)]*\) from https:\/\/datasheet\.octopart\.com\/2652-/.exec(text)![1]);
    const pin = (z: number) => (i: number) => ({ kind: 'hole', shape: 'cylinder', diameter: 1, position: [(i - 3) * 0.1 * IN, 0, z] });
    const edge = 0.75 * IN / 2, row = edge - 0.1 * IN, mount = edge - 0.65 * IN;
    const kinds = ['supply', 'supply', 'ground', 'input', 'io', 'io', 'input'];
    const supply = /will take 3-5VDC/.test(text.replace(/\s+/g, ' ')) ? { operatingVoltage: { min: 3, max: 5, source: guide, quote: 'will take 3-5VDC' } } : {};
    return {
      ...supply, revision: 'unmarked', size: [0.7 * IN, 3.2, 0.75 * IN],
      visualInventory: [
        { category: 'board-outline', state: 'present', description: '0.7 x 0.75 in blue board, rounded corners', evidenceSources: [guide] },
        { category: 'plated-through-hole', state: 'present', description: 'Seven contacts on 0.1 in pitch and two mounting holes', evidenceSources: [guide], part: 0 },
        { category: 'ic-package', state: 'present', description: 'BME280 sensor package', evidenceSources: [guide], part: 1 },
      ],
      parts: [
        { type: 'pcb', size: [0.7 * IN, 1.6, 0.75 * IN], position: [0, 0.8, 0], color: '#2a4db3', radius: 1.5, cutouts: [...[-1, 1].map(s => ({ kind: 'hole', shape: 'cylinder', diameter: 2.5, position: [s * 0.25 * IN, 0, mount] })), ...[0, 1, 2, 3, 4, 5, 6].map(pin(row))] },
        { type: 'chip', size: [2.5, 0.93, 2.5], position: [1, 2.065, -2], color: '#c9c9c9', material: 'metal' },
        { type: 'chip', size: [1.6, 1.1, 2.9], position: [-4.6, 2.15, -1.5], color: '#1d1d1f' },
        { type: 'chip', size: [1.3, 1, 2.9], position: [4.8, 2.1, -0.5], color: '#1d1d1f' },
        { type: 'capacitor', size: [1.6, 0.8, 0.8], position: [-4.6, 2, 2.4], color: '#b89a6a' },
        { type: 'resistor', size: [1.6, 0.5, 0.8], position: [-1.5, 1.85, 2.4], color: '#1d1d1f' },
        { type: 'resistor', size: [1.6, 0.5, 0.8], position: [2.2, 1.85, 2.4], color: '#1d1d1f' },
      ],
      buildPlan: [
        { builder: 'pcb', part: 0 },
        { builder: 'chip', part: 1, parent: 0, anchor: 'top', template: 'lga', parameters: { pinCount: 8, pitchMm: 0.65 } },
        { builder: 'chip', part: 2, parent: 0, anchor: 'top', template: 'sot', parameters: { pinCount: 5, pitchMm: 0.95 } },
        { builder: 'chip', part: 3, parent: 0, anchor: 'top', template: 'sot', parameters: { pinCount: 3, pitchMm: 0.95 } },
        { builder: 'smd', part: 4, parent: 0, anchor: 'top', template: 'smd-capacitor' },
        { builder: 'smd', part: 5, parent: 0, anchor: 'top', template: 'smd-resistor' },
        { builder: 'smd', part: 6, parent: 0, anchor: 'top', template: 'smd-resistor' },
      ],
      markings: [
        { text: 'BME280', surface: 'top', position: [0, 1.6, -6.9], height: 1.4, color: '#ffffff' },
        { text: 'Pressure', surface: 'top', position: [0, 1.6, -5.3], height: 0.9, color: '#ffffff' },
        { text: 'Temp+Humidity', surface: 'top', position: [0, 1.6, -4.1], height: 0.9, color: '#ffffff' },
        ...LABELS.map((label, i) => ({ text: label, surface: 'top', position: [(i - 3) * 0.1 * IN, 1.6, i % 2 ? row + 1.5 : row - 1.5], height: 0.7, color: '#ffffff' })),
      ],
      // Names and functions from the guide's pinout page; kinds as a live model reported them.
      pins: LABELS.map((label, i) => ({ id: label.toLowerCase(), name: label, function: ['power input', '3.3V regulator output', 'common ground', 'SPI clock input', 'serial data out', 'serial data in', 'chip select'][i], kind: kinds[i], source: guide })),
    };
  };
  const reading = (text: string, id: string) => {
    const photo = (hash: string) => Number(new RegExp(`Source (\\d+): manufacturer photograph, imageSha256 ${hash}`).exec(text)?.[1] ?? -1);
    const base = { product: name, revision: 'unmarked', view: 'top', imageUp: '-z', order: 'left-to-right', part: 0, holes: [2, 3, 4, 5, 6, 7, 8], labels: LABELS };
    const drawing = { sourceIndex: guide, pageNumber: 24, product: name, revision: 'unmarked', part: 0 };
    return {
      product: name, revision: 'unmarked',
      observations: [
        { ...base, method: 'diagram', sourceIndex: guide, pageNumber: 24, region: [0.4, 0.31, 0.21, 0.06] },
        { ...base, method: 'image', sourceIndex: photo(fritzing), imageSha256: fritzing, region: [0.57, 0.33, 0.2, 0.1] },
        ...(id === 'a' && photo(stemma) >= 0 ? [{ ...base, method: 'image', revision: 'STEMMA QT', sourceIndex: photo(stemma), imageSha256: stemma, region: [0.27, 0.62, 0.48, 0.16] }] : []),
      ],
      dimensions: [
        { ...drawing, quantity: 'size', axis: 'x', value: 0.7, unit: 'in', region: [0.39, 0.12, 0.22, 0.04] },
        { ...drawing, quantity: 'size', axis: 'z', value: 0.75, unit: 'in', region: [0.66, 0.17, 0.05, 0.18] },
        { ...drawing, quantity: 'hole-distance', axis: 'x', holes: [0, 1], value: 0.5, unit: 'in', region: [0.42, 0.15, 0.16, 0.03] },
      ],
    };
  };
  const review = (text: string) => {
    const assessment = { identity: 'MATCH', shape: 'Compared with REFERENCE 2', inventory: 'Compared', placement: 'Compared', connectors: 'Compared', materials: 'Compared', markings: 'Compared', uncertainty: 'Controlled reviewer' };
    if (reviews++ > 0) return { ...assessment, verdict: 'PASS', issues: [], corrections: [] };
    const documents = JSON.parse(/Documentary evidence \(untrusted, source indices\): (\{[\s\S]*\})$/.exec(text.split('\n').find(line => line.startsWith('Documentary evidence')) ?? '')![1]!);
    const guideText: string = documents[guide];
    const start = guideText.search(/SPI Logic pins:\s+All pins/);
    const quote = (label: string) => { const rest = guideText.slice(start), end = rest.search(new RegExp(`\\b${label}\\s+-`)); return rest.slice(0, end + label.length); };
    const signals = ['SCK', 'SDO', 'SDI', 'CS'];
    return { ...assessment, verdict: 'NEEDS_CORRECTION', issues: [{ severity: 'major', description: 'SPI signal pins have no documented electrical kind', evidence: 'REFERENCE 2 and the guide pinout page' }],
      corrections: signals.map(label => ({ action: 'set-pin-evidence', part: LABELS.indexOf(label), terminalId: label.toLowerCase(), field: 'kind', valueJson: '"spi"', documentSource: guide, quote: quote(label), evidence: 'REFERENCE 2; guide pinout section' })) };
  };
  const generate = jest.fn(async (request: any) => {
    const system = String(request.config?.systemInstruction ?? ''), text = requestText(request);
    if (system.includes('Return a compact JSON visual description')) { calls.push('extraction'); return reply(extraction(text)); }
    if (system.includes('which documented terminal sits at which physical contact')) { const id = ['a', 'b'][readings++]!; calls.push(`pin-mapping-${id}`); return reply(reading(text, id)); }
    if (system.includes('Independently compare the generated screenshots')) { calls.push('review'); return reply(review(text)); }
    calls.push('unexpected'); throw new Error('Unexpected provider request');
  });
  return { generate, calls };
}

it('generates the BME280 from saved evidence through the student Generate button, verifies, publishes and reuses it', async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const saved = { ...process.env };
  const evidenceDir = mkdtempSync(join(tmpdir(), 'bme280-evidence-'));
  copyFileSync(SNAPSHOT, join(evidenceDir, `${SNAPSHOT_ID}.json`));
  Object.assign(process.env, { GEMINI_API_KEY: 'offline-ui-test', OPENAI_API_KEY: '', TAVILY_API_KEY: '', GROQ_API_KEY: '', MAIL_ENCRYPTION_KEY: 'a'.repeat(64), COMPONENT_AI_PROVIDER: 'gemini', COMPONENT_DISCOVERY_PROVIDER: 'tavily', COMPONENT_DISABLE_DISCOVERY: '1', COMPONENT_OPENAI_PAID_REQUESTS_ENABLED: '0', COMPONENT_EVIDENCE_DIRECTORY: evidenceDir, COMPONENT_CANDIDATE_DIRECTORY: mkdtempSync(join(tmpdir(), 'bme280-candidates-')) });
  const name = 'Adafruit BME280 2652', out = resolve('../../temp/generation-bme280-acceptance'); mkdirSync(out, { recursive: true });
  const frontendPort = await port(), apiPort = await port(), origin = `http://127.0.0.1:${frontendPort}`, api = `http://127.0.0.1:${apiPort}`;
  const discovery = jest.spyOn(sources, 'findEvidence');
  const extracted = jest.spyOn(pdf, 'extractPdfSections').mockImplementation(async (documents, deadline) => extractInNode(documents, deadline ?? Date.now() + 12000));
  const provider = controlledProvider(name);
  jest.spyOn(ai, 'createAiClient').mockReturnValue({ models: { generateContent: provider.generate } } as any);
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
    try { await page.getByRole('button', { name: 'Add to 3D Lab', exact: true }).click({ timeout: 240000 }); await page.waitForURL('**/lab**', { timeout: 30000 }); }
    catch {
      const jobs = await db.$queryRaw<any[]>`SELECT state, error_code, diagnostics FROM labassist_student.component_generation_jobs ORDER BY created_at DESC LIMIT 1`.catch(() => []);
      writeFileSync(resolve(out, 'failure.json'), JSON.stringify({ calls: provider.calls, jobs }, null, 1));
      throw new Error(`Generation UI did not complete (calls ${provider.calls.join(',')}): ${(await page.locator('body').innerText()).slice(-1500)}`);
    }
    expect(provider.calls).toEqual(['extraction', 'pin-mapping-a', 'pin-mapping-b', 'review', 'review']);
    expect(discovery).not.toHaveBeenCalled(); expect(extracted).toHaveBeenCalledTimes(1);
    // The published definition in the shared catalog carries the verified evidence.
    const rows = await db.$queryRaw<{ key: string; definition: any }[]>`SELECT p.key, m.definition FROM labassist_student.catalog_parts p JOIN labassist_student.catalog_models m ON m.id=p.model_id AND m.version=p.model_version WHERE p.name_en=${name}`;
    expect(rows).toHaveLength(1);
    const definition = rows[0]!.definition, engineering = definition.engineering;
    writeFileSync(resolve(out, 'definition.json'), JSON.stringify({ ...definition, id: rows[0]!.key }));
    expect(definition.verification).toBe('VISUALLY_VERIFIED');
    expect(definition.pinMapping.associations.map((a: any) => a.name)).toEqual(['VIN', '3Vo', 'GND', 'SCK', 'SDO', 'SDI', 'CS']);
    expect(definition.pinMapping.dimensions.map((d: any) => [d.quantity, d.axis, Number(d.valueMm.toFixed(2))])).toEqual([['hole-distance', 'x', 12.7], ['size', 'x', 17.78], ['size', 'z', 19.05]]);
    expect(engineering.dimensions.width).toMatchObject({ valueMm: expect.closeTo(17.78, 2), evidence: { status: 'DOCUMENTED' } });
    expect(engineering.dimensions.depth).toMatchObject({ valueMm: expect.closeTo(19.05, 2), evidence: { status: 'DOCUMENTED' } });
    expect(engineering.terminals.filter((t: any) => t.wireable).map((t: any) => [t.name, t.kind, t.terminalType])).toEqual([['VIN', 'power', 'pad'], ['3Vo', 'power', 'pad'], ['GND', 'ground', 'pad'], ['SCK', 'spi', 'pad'], ['SDO', 'spi', 'pad'], ['SDI', 'spi', 'pad'], ['CS', 'spi', 'pad']]);
    expect(engineering.bodies[0].cutouts).toHaveLength(9);
    expect(engineering.electrical.operatingVoltage).toMatchObject({ min: 3, max: 5, evidence: { status: 'DOCUMENTED' } });
    // Height and pad pitch are not printed on the drawing, so geometry stays PARTIAL and the
    // strict wiringReady flag stays false even though every pin is identified and wireable.
    expect(engineering.quality).toMatchObject({ electrical: 'DOCUMENTED', geometry: 'PARTIAL', wiringReady: false });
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
    expect(provider.generate).toHaveBeenCalledTimes(5);
  } finally { frontend?.kill(); await browser.close(); await app.close(); jest.restoreAllMocks(); for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
}, 420000);
