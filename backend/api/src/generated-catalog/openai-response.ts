/** Response handling and cost accounting for the component pipeline.
 * No credentials, network access, retries, or persistent state live in this module.
 */
export type OpenAiPrices = { inputPerMillion: number; outputPerMillion: number; searchPerCall: number };
export type OpenAiBounds = { inputTokens: number; outputTokens: number; searchCalls: number };
export type OpenAiUsage = { inputTokens: number; outputTokens: number; searchCalls: number; estimatedDollars: number };

function nonnegative(value: number): boolean { return Number.isFinite(value) && value >= 0; }

/** The caller must supply a defensible upper bound, including image/PDF and search content tokens. */
export function estimateOpenAiCost(bounds: OpenAiBounds, prices: OpenAiPrices): number {
  if (![bounds.inputTokens, bounds.outputTokens, bounds.searchCalls].every(Number.isSafeInteger) ||
      ![bounds.inputTokens, bounds.outputTokens, bounds.searchCalls, prices.inputPerMillion, prices.outputPerMillion, prices.searchPerCall].every(nonnegative))
    throw new Error('Invalid OpenAI cost estimate');
  const longContext=bounds.inputTokens>272000;
  return (bounds.inputTokens * prices.inputPerMillion * (longContext ? 2 : 1) + bounds.outputTokens * prices.outputPerMillion * (longContext ? 1.5 : 1)) / 1_000_000 + bounds.searchCalls * prices.searchPerCall;
}

/** Provider messages and errors are deliberately not included in thrown exceptions. */
export function readOpenAiResponse(body: unknown, prices: OpenAiPrices): { text: string; usage: OpenAiUsage } {
  if (!body || typeof body !== 'object') throw new Error('Invalid OpenAI response');
  const response = body as Record<string, unknown>;
  if (response.status !== 'completed' || !Array.isArray(response.output)) throw new Error('Incomplete OpenAI response');
  const outputs = response.output as Record<string, unknown>[];
  const content = outputs.flatMap(item => item && item.type === 'message' && Array.isArray(item.content) ? item.content : []) as Record<string, unknown>[];
  if (content.some(item => item.type === 'refusal')) throw new Error('OpenAI response refused');
  const texts = content.filter(item => item.type === 'output_text' && typeof item.text === 'string').map(item => item.text as string);
  if (texts.length !== 1 || !texts[0]) throw new Error('Invalid OpenAI response content');
  const usage = response.usage as Record<string, unknown> | undefined;
  const inputTokens = usage?.input_tokens, outputTokens = usage?.output_tokens;
  if (typeof inputTokens !== 'number' || typeof outputTokens !== 'number') throw new Error('Missing OpenAI usage');
  const searchCalls = outputs.filter(item => item?.type === 'web_search_call' && (item.action as Record<string, unknown> | undefined)?.type === 'search').length;
  return { text: texts[0], usage: { inputTokens, outputTokens, searchCalls, estimatedDollars: estimateOpenAiCost({inputTokens, outputTokens, searchCalls}, prices) } };
}
