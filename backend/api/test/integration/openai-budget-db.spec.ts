import {PrismaClient} from '@prisma/client';
import {databaseOpenAiBudget} from '../../src/generated-catalog/openai-budget';

const url=process.env.COMPONENT_BUDGET_TEST_DATABASE_URL;
const integration=url ? describe : describe.skip;
integration('OpenAI durable budget on an explicitly supplied disposable database',()=>{
  let db:PrismaClient;
  beforeAll(async()=>{db=new PrismaClient({datasources:{db:{url}}});await db.$connect();});
  afterAll(async()=>{await db.$disconnect();});
  it('atomically limits concurrency and prevents retry of an ambiguous reservation after recovery',async()=>{
    const id=`test_${Date.now()}`,prices={inputPerMillion:1,outputPerMillion:1,searchPerCall:0};
    const a=databaseOpenAiBudget(db as any,{budgetId:id,identity:'component-a',limitMicrousd:100,prices});
    const b=databaseOpenAiBudget(db as any,{budgetId:id,identity:'component-b',limitMicrousd:100,prices});
    const bounds={inputTokens:70,outputTokens:0,searchCalls:0};
    const results=await Promise.allSettled([a.reserve('extraction',bounds),b.reserve('extraction',bounds)]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const winner=results[0]!.status==='fulfilled'?a:b;
    const rows=await db.$queryRaw<{reserved_microusd:bigint}[]>`SELECT reserved_microusd FROM labassist_student.component_openai_budgets WHERE id=${id}`;
    expect(Number(rows[0]!.reserved_microusd)).toBe(70);
    await winner.settle('extraction',{inputTokens:10,outputTokens:5,searchCalls:0,estimatedDollars:0.000015});
    const settled=await db.$queryRaw<{reserved_microusd:bigint}[]>`SELECT reserved_microusd FROM labassist_student.component_openai_budgets WHERE id=${id}`;
    expect(Number(settled[0]!.reserved_microusd)).toBe(15);
    const requests=await db.$queryRaw<{state:string}[]>`SELECT state FROM labassist_student.component_openai_requests WHERE budget_id=${id}`;
    expect(requests).toEqual([{state:'COMPLETED'}]);
    const recoveryId=`${id}_recovery`;
    const config={budgetId:recoveryId,identity:'component',limitMicrousd:1000,prices};
    await databaseOpenAiBudget(db as any,config).reserve('review',bounds);
    await expect(databaseOpenAiBudget(db as any,config).reserve('review',bounds)).rejects.toThrow('already reserved');
    const recovery=await db.$queryRaw<{reserved_microusd:bigint}[]>`SELECT reserved_microusd FROM labassist_student.component_openai_budgets WHERE id=${recoveryId}`;
    expect(Number(recovery[0]!.reserved_microusd)).toBe(70);
  });
  it('settles concurrent requests atomically and persists counts before rejected reservations',async()=>{
    const id=`settlement_${Date.now()}`,prices={inputPerMillion:1,outputPerMillion:1,searchPerCall:0};
    const a=databaseOpenAiBudget(db as any,{budgetId:id,identity:'a',limitMicrousd:200,prices});
    const b=databaseOpenAiBudget(db as any,{budgetId:id,identity:'b',limitMicrousd:200,prices});
    await Promise.all([a.reserve('review',{inputTokens:90,outputTokens:0,searchCalls:0}),b.reserve('review',{inputTokens:90,outputTokens:0,searchCalls:0})]);
    await Promise.all([a.settle('review',{inputTokens:10,outputTokens:0,searchCalls:0,estimatedDollars:.00001}),b.settle('review',{inputTokens:20,outputTokens:0,searchCalls:0,estimatedDollars:.00002})]);
    const rows=await db.$queryRaw<{reserved_microusd:bigint}[]>`SELECT reserved_microusd FROM labassist_student.component_openai_budgets WHERE id=${id}`;
    expect(Number(rows[0]!.reserved_microusd)).toBe(30);
    await a.claimCount('extraction');await a.recordCount('extraction',400);
    await expect(a.reserve('extraction',{inputTokens:400,outputTokens:0,searchCalls:0})).rejects.toThrow('budget exhausted');
    const counts=await db.$queryRaw<{input_tokens:bigint}[]>`SELECT input_tokens FROM labassist_student.component_openai_count_claims WHERE budget_id=${id} AND identity_key='a' AND stage='extraction'`;
    expect(Number(counts[0]!.input_tokens)).toBe(400);
  });
  it('claims one count across concurrent workers and accounts for usage above the estimate',async()=>{
    const id=`count_${Date.now()}`, prices={inputPerMillion:1,outputPerMillion:1,searchPerCall:0};
    const config={budgetId:id,identity:'component',limitMicrousd:100,prices};
    const a=databaseOpenAiBudget(db as any,config), b=databaseOpenAiBudget(db as any,config);
    const claims=await Promise.allSettled([a.claimCount('discovery'),b.claimCount('discovery')]);
    expect(claims.filter(item=>item.status==='fulfilled')).toHaveLength(1);
    await a.reserve('discovery',{inputTokens:50,outputTokens:0,searchCalls:0});
    await a.settle('discovery',{inputTokens:120,outputTokens:0,searchCalls:0,estimatedDollars:0.00012});
    const rows=await db.$queryRaw<{reserved_microusd:bigint}[]>`SELECT reserved_microusd FROM labassist_student.component_openai_budgets WHERE id=${id}`;
    expect(Number(rows[0]!.reserved_microusd)).toBe(120);
    await expect(a.reserve('review',{inputTokens:1,outputTokens:0,searchCalls:0})).rejects.toThrow('budget exhausted');
  });
  it('accepts pin-mapping and bounded review stages and reconciles reserved to settled usage',async()=>{
    const id=`stages_${Date.now()}`,prices={inputPerMillion:2,outputPerMillion:10,searchPerCall:0.01};
    const ledger=databaseOpenAiBudget(db as any,{budgetId:id,identity:'bme280',limitMicrousd:1_000_000,prices});
    const stages=['extraction','pin-mapping-a','pin-mapping-b','review','review-2'] as const;
    for(const stage of stages){await ledger.claimCount(stage);await ledger.recordCount(stage,1000);await ledger.reserve(stage,{inputTokens:20000,outputTokens:2000,searchCalls:0});}
    await expect(ledger.reserve('review-2',{inputTokens:1,outputTokens:1,searchCalls:0})).rejects.toThrow('already reserved');
    await expect(databaseOpenAiBudget(db as any,{budgetId:id,identity:'bme280',limitMicrousd:1_000_000,prices}).reserve('review-4' as any,{inputTokens:1,outputTokens:1,searchCalls:0})).rejects.toThrow();
    for(const [i,stage] of stages.entries()) await ledger.settle(stage,{inputTokens:1000*(i+1),outputTokens:100,searchCalls:0,estimatedDollars:0});
    const [budget]=await db.$queryRaw<{reserved_microusd:bigint}[]>`SELECT reserved_microusd FROM labassist_student.component_openai_budgets WHERE id=${id}`;
    const requests=await db.$queryRaw<{state:string;settled_microusd:bigint}[]>`SELECT state,settled_microusd FROM labassist_student.component_openai_requests WHERE budget_id=${id}`;
    expect(requests.every(r=>r.state==='COMPLETED')).toBe(true);
    expect(Number(budget!.reserved_microusd)).toBe(requests.reduce((sum,r)=>sum+Number(r.settled_microusd),0));
    expect(Number(budget!.reserved_microusd)).toBe([1,2,3,4,5].reduce((sum,k)=>sum+Math.ceil((1000*k*2+100*10)),0));
  });
});
