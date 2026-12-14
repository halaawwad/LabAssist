/**
 * Unified catalog identity rules over the 54 built-in lab components, registered exactly as the
 * unified-catalog migration registers them: exact names, aliases, formatting, manufacturers, variants.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareIdentity, identityKeys, identityOf, resolveIdentity } from '../../src/generated-catalog/identity-registry';

const builtins = JSON.parse(readFileSync(resolve(__dirname, '../../shared-data/20261203003000_complete_lab_catalog.json'), 'utf8')).parts as any[];
/** Registry rows as the migration inserts them (first holder of a key keeps it). */
function registry(extra: { key: string; name: string; source: string }[] = []) {
  const rows = new Map<string, any>();
  const add = (partKey: string, nameEn: string, name: string, source: string) => { const id = identityOf(name); for (const key of identityKeys(id)) if (!rows.has(key)) rows.set(key, { identity_key: key, part_key: partKey, name_en: nameEn, manufacturer: id.manufacturer, model_ids: id.ids, compact_name: id.compact, source }); };
  for (const p of builtins) for (const name of [p.name_en, p.key, p.model, p.definition.name]) add(p.key, p.name_en, name, 'builtin');
  for (const e of extra) add(e.key, e.name, e.name, e.source);
  const list = [...rows.values()];
  return { $queryRaw: async () => list, $executeRaw: async () => 1 } as any;
}

describe('built-in lab components', () => {
  it('registers all 54 built-ins with distinct exact names', () => {
    expect(builtins).toHaveLength(54);
    const names = builtins.map(p => `name|${identityOf(p.name_en).compact}`);
    expect(new Set(names).size).toBe(54);
  });
  it.each(builtins.map(p => [p.name_en, p.key]))('%s resolves to itself by its name, key and formatting variants', async (name, key) => {
    const db = registry();
    for (const request of [name, key, String(name).toUpperCase(), ` ${name}  `]) expect(await resolveIdentity(db, request)).toEqual({ status: 'exact', key });
  });
  it('resolves model ids to their part unless the id is another part\'s key', async () => {
    const db = registry(), keys = new Set(builtins.map(p => identityOf(p.key).compact));
    for (const p of builtins) {
      const result = await resolveIdentity(db, p.model);
      if (keys.has(identityOf(p.model).compact) && identityOf(p.model).compact !== identityOf(p.key).compact) expect(result.status).not.toBe('none');
      else expect([JSON.stringify(result), p.key]).toEqual([JSON.stringify(result.status === 'exact' ? { status: 'exact', key: p.key } : result), p.key]);
    }
  });
});

describe('aliases, formatting, manufacturers and variants', () => {
  const db = registry([{ key: 'generated-bme', name: 'Adafruit BME280 2652', source: 'generated' }]);
  it.each([['HC-SR04', 'hc_sr04'], ['hc sr04', 'hc_sr04'], ['HC_SR04', 'hc_sr04'], ['hc-sr04 ultrasonic sensor', 'hc_sr04'], ['ADAFRUIT BME280 2652', 'generated-bme'], ['Adafruit BME280 #2652', 'generated-bme']])('%s is the existing part', async (request, key) => expect(await resolveIdentity(db, request)).toEqual({ status: 'exact', key }));
  it.each(['HC-SR04P', 'SparkFun BME280', 'Adafruit BME680 3660', 'Acme Ranger AR100'])('%s is a distinct product: generation may proceed', async request => expect((await resolveIdentity(db, request)).status).toBe('none'));
  it.each([['BME280', ['generated-bme']], ['SparkFun HC-SR04', ['hc_sr04']], ['Ultrasonic sensor', ['hc_sr04']]])('%s is ambiguous: the student is asked to choose', async (request, keys) => {
    const result = await resolveIdentity(db, request);
    expect(result.status).toBe('ambiguous');
    expect((result as any).candidates.map((c: any) => c.key)).toEqual(expect.arrayContaining(keys as string[]));
  });
  it.each(['Acme BME280 2652', 'Acme Adafruit-clone BME280 #2652'])('%s names an unknown maker: never reused as the Adafruit part', async request => expect((await resolveIdentity(db, request)).status).toBe('none'));
  it('an unknown maker against a part without a maker is clarified; descriptive words still match', async () => {
    expect((await resolveIdentity(db, 'Acme HC-SR04')).status).toBe('ambiguous');
    expect(await resolveIdentity(db, 'genuine Adafruit BME280 2652')).toEqual({ status: 'exact', key: 'generated-bme' });
    expect(await resolveIdentity(db, 'HC-SR04 ultrasonic sensor')).toEqual({ status: 'exact', key: 'hc_sr04' });
  });
  it('two products sharing a designation: each exact name resolves, the bare designation is clarified', async () => {
    const esp = builtins.filter(p => identityOf(p.name_en).ids.includes('esp8266'));
    expect(esp.length).toBe(2);
    for (const p of esp) expect(await resolveIdentity(db, p.name_en)).toEqual({ status: 'exact', key: p.key });
    expect((await resolveIdentity(db, 'ESP8266')).status).toBe('ambiguous');
  });
  it('does not reuse a board or module for an explicitly different physical form', async () => {
    expect(compareIdentity(identityOf('ESP8266 chip'), identityOf('ESP8266 NodeMCU LoLin V3'))).not.toBe('exact');
    expect(compareIdentity(identityOf('ESP8266 module'), identityOf('ESP8266 NodeMCU LoLin V3'))).not.toBe('exact');
    expect(compareIdentity(identityOf('ESP8266 development board'), identityOf('ESP8266 Wi-Fi Module'))).not.toBe('exact');
    expect(await resolveIdentity(db, 'ESP8266 NodeMCU LoLin V3')).toEqual({ status: 'exact', key: 'esp8266_nodemcu' });
    expect(await resolveIdentity(db, 'ESP8266 Wi-Fi Module')).toEqual({ status: 'exact', key: 'esp8266_module' });
  });
  it('clarifies the ESP8266 family even when only one physical variant is registered', async () => {
    const onlyBoard = registry();
    const original = onlyBoard.$queryRaw;
    onlyBoard.$queryRaw = async () => (await original()).filter((row: any) => row.part_key === 'esp8266_nodemcu');
    expect((await resolveIdentity(onlyBoard, 'ESP8266')).status).toBe('ambiguous');
    expect(await resolveIdentity(onlyBoard, 'ESP8266 NodeMCU LoLin V3')).toEqual({ status: 'exact', key: 'esp8266_nodemcu' });
  });
  it('does not reuse a different package or board revision', () => {
    expect(compareIdentity(identityOf('NE555P DIP-8'), identityOf('NE555P SOIC-8'))).toBe('distinct');
    expect(compareIdentity(identityOf('NE555P SOIC-8'), identityOf('NE555P SOIC'))).toBe('ambiguous');
    expect(compareIdentity(identityOf('ESP8266 NodeMCU V2'), identityOf('ESP8266 NodeMCU V3'))).toBe('distinct');
    expect(compareIdentity(identityOf('NE555P DIP-8'), identityOf('NE555P DIP-8'))).toBe('exact');
  });
  it('a rating is not an identity', () => {
    expect(identityOf('12V water pump').ids).toEqual([]);
    expect(identityOf('Resistor 220mm 5V').ids).toEqual([]);
    // A manufacturer-qualified request against a generic part is clarified, as for "SparkFun HC-SR04".
    expect(compareIdentity(identityOf('Texas Instruments NE555P'), identityOf('NE555P timer'))).toBe('ambiguous');
    expect(compareIdentity(identityOf('NE555P'), identityOf('NE555P timer'))).toBe('exact');
  });
});
