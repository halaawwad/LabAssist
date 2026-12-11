import type { Database } from '../database/database.service';
import { estimateOpenAiCost, type OpenAiBounds, type OpenAiPrices, type OpenAiUsage } from './openai-response';
import type { OpenAiReservation, OpenAiStage } from './openai-provider';

/** Completed usage is settled atomically; ambiguous requests retain their full reservation. */
export function databaseOpenAiBudget(db:Database, config:{budgetId:string;identity:string;limitMicrousd:number;prices:OpenAiPrices}):OpenAiReservation {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(config.budgetId) || !config.identity ||
      !Number.isSafeInteger(config.limitMicrousd) || config.limitMicrousd <= 0) throw new Error('Invalid OpenAI budget configuration');
  return {
    async claimCount(stage:OpenAiStage) {
      await db.$transaction(async tx=>{
        await tx.$executeRaw`INSERT INTO labassist_student.component_openai_budgets(id,limit_microusd) VALUES(${config.budgetId},${config.limitMicrousd}) ON CONFLICT (id) DO NOTHING`;
        const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.component_openai_budgets WHERE id=${config.budgetId} AND limit_microusd=${config.limitMicrousd} AND reserved_microusd<limit_microusd FOR UPDATE`;
        if(!rows.length) throw new Error('OpenAI budget exhausted or configuration changed');
        const count=await tx.$executeRaw`INSERT INTO labassist_student.component_openai_count_claims(budget_id,identity_key,stage) VALUES(${config.budgetId},${config.identity},${stage}) ON CONFLICT DO NOTHING`;
        if(count!==1) throw new Error('OpenAI token count already claimed; manual reconciliation required');
      });
    },
    async recordCount(stage:OpenAiStage,tokens:number) {
      if (!Number.isSafeInteger(tokens) || tokens<0) throw new Error('Invalid OpenAI token count');
      const count=await db.$executeRaw`UPDATE labassist_student.component_openai_count_claims SET input_tokens=${tokens}, completed_at=now() WHERE budget_id=${config.budgetId} AND identity_key=${config.identity} AND stage=${stage} AND input_tokens IS NULL`;
      if(count!==1) throw new Error('OpenAI token count could not be recorded');
    },
    async reserve(stage:OpenAiStage,bounds:OpenAiBounds) {
      const cost=Math.ceil(estimateOpenAiCost(bounds,config.prices)*1_000_000);
      if (!Number.isSafeInteger(cost) || cost < 1) throw new Error('Invalid OpenAI reservation');
      await db.$transaction(async tx=>{
        await tx.$executeRaw`INSERT INTO labassist_student.component_openai_budgets(id,limit_microusd) VALUES(${config.budgetId},${config.limitMicrousd}) ON CONFLICT (id) DO NOTHING`;
        const rows=await tx.$queryRaw<{id:string}[]>`UPDATE labassist_student.component_openai_budgets SET reserved_microusd=reserved_microusd+${cost} WHERE id=${config.budgetId} AND limit_microusd=${config.limitMicrousd} AND reserved_microusd+${cost}<=limit_microusd RETURNING id`;
        if (!rows.length) throw new Error('OpenAI budget exhausted or configuration changed');
        const added=await tx.$queryRaw<{stage:string}[]>`INSERT INTO labassist_student.component_openai_requests(budget_id,identity_key,stage,reserved_microusd) VALUES(${config.budgetId},${config.identity},${stage},${cost}) ON CONFLICT DO NOTHING RETURNING stage`;
        if (!added.length) throw new Error('OpenAI operation already reserved; manual reconciliation required');
      });
    },
    async settle(stage:OpenAiStage,usage:OpenAiUsage) {
      const serialized=JSON.stringify(usage);
      const actual=Math.ceil(estimateOpenAiCost({inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,searchCalls:usage.searchCalls},config.prices)*1_000_000);
      if(!Number.isSafeInteger(actual)) throw new Error('Invalid OpenAI usage; reservation retained');
      await db.$transaction(async tx=>{
        const rows=await tx.$queryRaw<{reserved_microusd:bigint}[]>`SELECT reserved_microusd FROM labassist_student.component_openai_requests WHERE budget_id=${config.budgetId} AND identity_key=${config.identity} AND stage=${stage} AND state='RESERVED' FOR UPDATE`;
        if(rows.length!==1) throw new Error('OpenAI usage could not be recorded; reservation retained');
        const delta=actual-Number(rows[0]!.reserved_microusd);
        await tx.$executeRaw`UPDATE labassist_student.component_openai_budgets SET reserved_microusd=reserved_microusd+${delta} WHERE id=${config.budgetId}`;
        const count=await tx.$executeRaw`UPDATE labassist_student.component_openai_requests SET state='COMPLETED',usage=${serialized}::jsonb,settled_microusd=${actual} WHERE budget_id=${config.budgetId} AND identity_key=${config.identity} AND stage=${stage} AND state='RESERVED'`;
        if(count!==1) throw new Error('OpenAI usage could not be recorded; reservation retained');
      });
    },
  };
}
