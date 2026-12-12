import { GeneratedCatalogService } from '../../src/generated-catalog/generated-catalog.service';
import { Role } from '../../src/common/security/identity';
import * as discovery from '../../src/generated-catalog/technical-sources';
import * as ai from '../../src/suggest/aiEngine';

it('fails closed before provider requests when generation is not configured', async () => {
  const sql: string[] = [];
  const execute = jest.fn(async (query: TemplateStringsArray) => {sql.push(query.join('?')); return 1;});
  const tx = {$executeRaw:execute,$queryRaw:jest.fn(async()=>[])};
  const service = new GeneratedCatalogService({$executeRaw:execute,$transaction:async(fn:any)=>fn(tx)} as any);
  const search=jest.spyOn(discovery,'findEvidence');
  const provider=jest.spyOn(ai,'createAiClient');
  const old=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;
  try {
    await expect(service.resolve({id:'student',role:Role.STUDENT} as any,'Fixture 123')).rejects.toThrow('not configured');
    expect(search).not.toHaveBeenCalled(); expect(provider).not.toHaveBeenCalled();
    expect(sql.some(s=>s.includes('INSERT INTO labassist_student.catalog_models'))).toBe(false);
  } finally { if(old!==undefined)process.env.GEMINI_API_KEY=old;search.mockRestore(); provider.mockRestore(); }
});

it('fails closed for the OpenAI selection without calling Gemini or discovery', async () => {
  const execute = jest.fn(async () => 1);
  const tx = {$executeRaw:execute,$queryRaw:jest.fn(async()=>[])};
  const service = new GeneratedCatalogService({$executeRaw:execute,$transaction:async(fn:any)=>fn(tx)} as any);
  const search=jest.spyOn(discovery,'findEvidence');
  const provider=jest.spyOn(ai,'createAiClient');
  const previous=process.env.COMPONENT_AI_PROVIDER;
  process.env.COMPONENT_AI_PROVIDER='openai';
  try {
    await expect(service.resolve({id:'student',role:Role.STUDENT} as any,'Fixture 123')).rejects.toThrow('budget controls');
    expect(search).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  } finally {
    if(previous===undefined) delete process.env.COMPONENT_AI_PROVIDER; else process.env.COMPONENT_AI_PROVIDER=previous;
    search.mockRestore(); provider.mockRestore();
  }
});
