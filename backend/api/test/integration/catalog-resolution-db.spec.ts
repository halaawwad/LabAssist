/** Unified catalog on real PostgreSQL: built-ins, idempotent migration, reconciliation and concurrency. */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Database } from '../../src/database/database.service';
import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { identityOf, reconcileCatalogIdentities, registerIdentity, resolveIdentity } from '../../src/generated-catalog/identity-registry';
import { Role } from '../../src/common/security/identity';
import * as ai from '../../src/suggest/aiEngine';
import * as sources from '../../src/generated-catalog/technical-sources';
import * as pdf from '../../src/generated-catalog/pdf-evidence';
import * as renderer from '../../src/generated-catalog/candidate-renderer';
import * as review from '../../src/generated-catalog/visual-review';

const builtins = JSON.parse(readFileSync(resolve('shared-data/20261203003000_complete_lab_catalog.json'), 'utf8')).parts as any[];
const migration = readFileSync(resolve('prisma/migrations/20261211000100_unified_catalog_identities/migration.sql'), 'utf8');
const statements = migration.split(/;\s*\n/).map(s => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

it('registers the built-ins idempotently, answers them with no AI call, reconciles duplicates and deduplicates concurrent requests', async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Dedicated test database required');
  const db = new Database(); await db.$connect();
  const saved = { ...process.env };
  Object.assign(process.env, { GEMINI_API_KEY: 'offline-test-key', COMPONENT_AI_PROVIDER: 'gemini', COMPONENT_DISCOVERY_PROVIDER: 'tavily', COMPONENT_EVIDENCE_DIRECTORY: mkdtempSync(join(tmpdir(), 'catalog-evidence-')), COMPONENT_CANDIDATE_DIRECTORY: mkdtempSync(join(tmpdir(), 'catalog-candidates-')) });
  const counts = async () => (await db.$queryRaw<any[]>`SELECT (SELECT count(*) FROM labassist_student.catalog_parts)::int AS parts, (SELECT count(*) FROM labassist_student.catalog_models)::int AS models, (SELECT count(*) FROM labassist_student.catalog_pins)::int AS pins, (SELECT count(*) FROM labassist_student.catalog_identities)::int AS identities`)[0];
  try {
    // Self-contained: other suites truncate the catalog, so the migration itself registers the built-ins here.
    for (const statement of statements) await db.$executeRawUnsafe(statement);
    // 1. Every built-in is a searchable catalog part with its pins and identity.
    const keys = builtins.map(p => p.key);
    const present = await db.$queryRaw<{ key: string; pins: number }[]>`SELECT p.key, (SELECT count(*) FROM labassist_student.catalog_pins c WHERE c.model_id=p.model_id AND c.model_version=p.model_version)::int AS pins FROM labassist_student.catalog_parts p WHERE p.key = ANY(${keys}::text[]) AND p.active`;
    expect(present).toHaveLength(54);
    for (const p of builtins) expect(present.find(r => r.key === p.key)!.pins).toBe(p.definition.pins.length);
    // 2. Re-running the migration on a populated database changes nothing.
    const before = await counts();
    for (const statement of statements) await db.$executeRawUnsafe(statement);
    expect(await counts()).toEqual(before);
    // 3. Existing components are answered without discovery, provider calls or generation.
    const output = jest.fn(); jest.spyOn(ai, 'createAiClient').mockReturnValue({ models: { generateContent: output } } as any);
    const discover = jest.spyOn(sources, 'findEvidence');
    const service = new GeneratedCatalogService(db), actor = { id: randomUUID(), role: Role.STUDENT } as any;
    for (const request of ['HC-SR04', 'hc sr04', 'HC-SR04 Ultrasonic Sensor']) expect(await service.resolve(actor, request)).toEqual({ key: 'hc_sr04', generated: false });
    await expect(service.resolve(actor, 'ESP8266')).rejects.toThrow('Several catalog components match');
    expect(output).not.toHaveBeenCalled(); expect(discover).not.toHaveBeenCalled();
    // A designation shared by two different physical products must not create a supersession link.
    const model = `ZQ${randomUUID().replace(/-/g, '')}`, chip = `chip-${randomUUID()}`, board = `board-${randomUUID()}`;
    for (const [key, name] of [[chip, `${model} chip`], [board, `${model} module`]]) {
      await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition,sealed) VALUES(${key},1,${name},'{}'::jsonb,true)`;
      await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,active) VALUES(${key},${key},1,'parts',${name},${name},'identity fixture',true)`;
      expect(await registerIdentity(db, key, name, 'catalog')).toBe(key);
    }
    expect((await resolveIdentity(db, model)).status).toBe('ambiguous');
    expect(await resolveIdentity(db, `${model} chip`)).toEqual({ status: 'exact', key: chip });
    expect(await resolveIdentity(db, `${model} module`)).toEqual({ status: 'exact', key: board });
    expect(await db.$queryRaw`SELECT part_key FROM labassist_student.catalog_part_links WHERE part_key IN (${chip},${board})`).toEqual([]);
    // A short alias held by one part is not proof that a part whose full name equals it is a duplicate.
    const bare = `bare-${randomUUID()}`, identity = identityOf(model);
    await db.$executeRaw`INSERT INTO labassist_student.catalog_identities(identity_key,part_key,manufacturer,model_ids,compact_name,source,kind) VALUES(${'name|'+identity.compact},${chip},NULL,${identity.ids}::text[],${identity.compact},'catalog','alias')`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition,sealed) VALUES(${bare},1,${model},'{}'::jsonb,true)`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,active) VALUES(${bare},${bare},1,'parts',${model},${model},'identity fixture',true)`;
    expect(await registerIdentity(db, bare, model, 'catalog')).toBe(bare);
    expect(await db.$queryRaw`SELECT part_key FROM labassist_student.catalog_part_links WHERE part_key=${bare}`).toEqual([]);
    expect((await db.$queryRaw<any[]>`SELECT part_key FROM labassist_student.catalog_identities WHERE part_key=${bare}`)).toHaveLength(1);
    // Preserve old links, but do not let an erroneous link hide a differently named variant.
    await db.$executeRaw`INSERT INTO labassist_student.catalog_part_links(part_key,superseded_by,reason) VALUES(${board},${chip},'legacy shared designation fixture')`;
    expect((await resolveIdentity(db, model)).status).toBe('ambiguous');
    expect(await resolveIdentity(db, `${model} module`)).toEqual({ status: 'exact', key: board });
    // 4. A duplicate generated part is linked to the built-in, never deleted; it stays reachable by key.
    const duplicate = `generated-${randomUUID().replace(/-/g, '')}`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_models(id,version,name,definition,sealed) VALUES(${duplicate},1,'HC-SR04 Ultrasonic Sensor',${JSON.stringify({ id: duplicate, name: 'HC-SR04 Ultrasonic Sensor', pins: [], generated: true, verification: 'PARTIALLY_VERIFIED' })}::jsonb,true)`;
    await db.$executeRaw`INSERT INTO labassist_student.catalog_parts(key,model_id,model_version,category_id,name_en,name_ar,description,active) VALUES(${duplicate},${duplicate},1,'parts','HC-SR04 Ultrasonic Sensor','HC-SR04 Ultrasonic Sensor','duplicate fixture',true)`;
    const reconciled = await reconcileCatalogIdentities(db);
    expect(reconciled.linked).toContainEqual({ part: duplicate, owner: 'hc_sr04' });
    expect((await db.$queryRaw<any[]>`SELECT active FROM labassist_student.catalog_parts WHERE key=${duplicate}`)[0].active).toBe(true);
    expect(await resolveIdentity(db, 'HC-SR04 Ultrasonic Sensor')).toEqual({ status: 'exact', key: 'hc_sr04' });
    expect((await reconcileCatalogIdentities(db)).linked).toEqual([]);
    // 5. Two simultaneous requests naming one new component differently generate it once.
    const image = Buffer.from('ranger-photo');
    jest.spyOn(sources, 'findEvidence').mockResolvedValue({ documents: [], pages: [{ url: 'https://acme.example/ar100', title: 'Acme Ranger AR100', text: 'Acme Ranger AR100 ultrasonic ranger. Dimensions: 45 x 20 mm.', tier: 'manufacturer' }], images: [{ url: 'https://acme.example/ar100.png', mimeType: 'image/png', data: image.toString('base64'), sha256: createHash('sha256').update(image).digest('hex') }] } as any);
    jest.spyOn(pdf, 'extractPdfSections').mockResolvedValue([]);
    const view = 'iVBORw0KGgo='; jest.spyOn(renderer, 'renderCandidate').mockResolvedValue({ top: view, bottom: view, front: view, rear: view, left: view, right: view, perspective: view } as any);
    jest.spyOn(review, 'verifyVisualCandidate').mockResolvedValue({ identity: 'MATCH', shape: 'ok', inventory: 'ok', placement: 'ok', connectors: 'ok', materials: 'ok', markings: 'ok', uncertainty: 'fixture', verdict: 'PASS', issues: [], corrections: [] } as any);
    const raw = JSON.parse(readFileSync(resolve('test/fixtures/compact-rich-geometry.json'), 'utf8').replace(/^﻿/, ''));
    raw.buildPlan = [{ builder: 'pcb', part: 0 }, { builder: 'chip', part: 1 }, { builder: 'lead', part: 2 }, { builder: 'smd', part: 3, count: 3, step: [3, 0, 0] }, { builder: 'femaleHeader', part: 4 }];
    output.mockResolvedValue({ text: JSON.stringify(raw), candidates: [{ finishReason: 'STOP' }] });
    const [first, second] = await Promise.all([service.resolve(actor, 'Acme Ranger AR100'), service.resolve(actor, 'ACME ranger AR-100')]);
    expect(first.key).toBe(second.key);
    expect([first.generated, second.generated].sort()).toEqual([false, true]);
    const extractions = output.mock.calls.filter((call: any) => String(call[0]?.config?.systemInstruction ?? '').includes('Return a compact JSON visual description'));
    expect(extractions).toHaveLength(1);
    expect((await db.$queryRaw<any[]>`SELECT count(*)::int AS n FROM labassist_student.catalog_parts WHERE name_en ILIKE 'acme ranger%'`)[0].n).toBe(1);
  } finally {
    jest.restoreAllMocks();
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    await db.$disconnect();
  }
}, 300000);
