import { resistorCatalogKey, matchCatalogItem } from "../../src/project-work/catalog-match";
import { ProjectFinanceService } from "../../src/project-finance/project-finance.service";
import { ProjectWorkService } from "../../src/project-work/project-work.service";
import { Role } from "../../src/common/security/identity";

describe("project BOM", () => {
  const member = { id: "student", role: Role.STUDENT } as any;
  const input = { items: [{ catalogKey: "board", name: "Untrusted name", quantity: 2, role: "Control", reason: "Needed" }, { name: "Solar panel", quantity: 1, role: "Power", reason: "Needed" }] };
  let tx: any, work: ProjectWorkService;
  beforeEach(() => {
    tx = { $queryRaw: jest.fn(async (strings: TemplateStringsArray) => strings.join("?").includes("project_students") ? [{ read_only: false }] : strings.join("?").includes("FROM labassist_student.project_budgets") ? [{ project_id: "project" }] : []), $executeRaw: jest.fn(async () => 1), catalog_parts: { findMany: jest.fn(async () => [{ key: "board", name_en: "Catalog Board" }]) } };
    const db = { $transaction: (fn: any) => fn(tx) } as any;
    work = new ProjectWorkService(db, new ProjectFinanceService(db));
  });
  it("rejects staff and nonmembers before reading or writing the BOM", async () => {
    await expect(work.bom({ ...member, role: Role.SUPERVISOR }, "project")).rejects.toThrow();
    tx.$queryRaw.mockResolvedValue([]);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("Project finances not found");
    expect(tx.$executeRaw.mock.calls.every((call: any[]) => String(call[0][0]).includes("pg_advisory_xact_lock"))).toBe(true);
  });
  it("saves verified catalog names and missing requirements in one transaction", async () => {
    await expect(work.saveBomSuggestions(member, "project", input)).resolves.toEqual({ saved: 2 });
    const calls = tx.$executeRaw.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[1]).toContain("Catalog Board");
    expect(calls[1]).not.toContain("Untrusted name");
    expect(calls[2]).toContain("Solar panel");
  });
  it("rejects writes to a read-only project and requires a configured budget", async () => {
    tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => strings.join("?").includes("project_students") ? [{ read_only: true }] : []);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("read-only");
    tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => strings.join("?").includes("project_students") ? [{ read_only: false }] : []);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("budget and currency first");
  });
  it("rejects unknown catalog keys and stale or cross-project edits", async () => {
    tx.catalog_parts.findMany.mockResolvedValue([]);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("no longer available");
    expect(tx.$executeRaw.mock.calls.every((call: any[]) => String(call[0][0]).includes("pg_advisory_xact_lock"))).toBe(true);
    await expect(work.updateBomItem(member, "project", "other-item", { expectedRevision: 0, quantity: 3 })).rejects.toThrow("changed or was not found");
  });
});

describe('resistor value catalog matching', () => {
  const available = new Set(['resistor_220','resistor_10k','resistor_variable']);
  it.each([['Resistor 220 ohm','resistor_220'],['220 ohm Resistor',null],['Resistor 10 kohm','resistor_10k'],['Resistor 10k ohm','resistor_10k'],['مقاومة ٢٢٠ أوم','resistor_220'],['Resistor 100 ohm','resistor_variable'],['Resistor 1k ohm','resistor_variable'],['Resistor 1M ohm','resistor_variable'],['Photoresistor 220 ohm',null],['Resistor -5 ohm',null],['Resistor 0 ohm',null],['Arduino 220',null]])('matches %s only to its supported resistor family', (name, expected) => {
    expect(resistorCatalogKey(name,available)).toBe(expected);
  });
  it('does not invent a catalog family when unavailable', () => {
    expect(resistorCatalogKey('Resistor 220 ohm',new Set())).toBeNull();
    expect(resistorCatalogKey('Resistor 220 ohm',new Set(['resistor_variable']))).toBe('resistor_variable');
  });
});

describe('complete existing lab catalog matching',()=>{
 const data=require('../../shared-data/20261203003000_complete_lab_catalog.json');
 const catalog=data.parts.map((p:any)=>({key:p.key,name_en:p.name_en,name_ar:p.name_ar}));
 it('recognizes every canonical component key and complete English/Arabic name',()=>{
  expect(catalog).toHaveLength(54);
  for(const part of catalog) for(const name of [part.key,part.name_en,part.name_ar]) expect(matchCatalogItem(name,catalog)).toBe(part.key);
 });
 it.each([['Battery 9V','power_source'],['Battery 3.7V','power_source'],['بطارية ٩ فولت','power_source'],['Power supply 12V 5A','power_source'],['Arduino Mega','arduino_mega'],['Resistor 220 ohm','resistor_220'],['Arduino Omega',null],['Battery unknown model',null],['Arduino Uno R99',null]])('resolves %s without inventing a model',(name,key)=>expect(matchCatalogItem(name,catalog)).toBe(key));
 it('rejects ambiguity and absent families',()=>{
  expect(matchCatalogItem('Battery 9V',[])).toBeNull();
  expect(matchCatalogItem('board',[{key:'a',name_en:'board',name_ar:'a'},{key:'b',name_en:'board',name_ar:'b'}])).toBeNull();
 });
});
