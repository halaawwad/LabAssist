/** Reviewed standard text-token rates; unknown or more expensive models require an explicit budget adapter review. */
export const MODEL_PRICE_REVIEW={date:'2026-12-12',source:'https://developers.openai.com/api/docs/pricing'};
export function budgetedModelRates(model:string):[number,number,number]|undefined{
 const aliases:Record<string,string>={'gpt-4.1-mini-2025-04-14':'gpt-4.1-mini','gpt-4.1-nano-2025-04-14':'gpt-4.1-nano','gpt-4o-mini-2024-07-18':'gpt-4o-mini'};
 const rates:Record<string,[number,number,number]>={'gpt-4.1-mini':[.4,1.6,.1],'gpt-4.1-nano':[.1,.4,.025],'gpt-4o-mini':[.15,.6,.075]};return rates[aliases[model]??model];
}
export function requireBudgetedModel(model:string){if(!budgetedModelRates(model))throw Error('Configured OpenAI model requires reviewed budget rates');}
