import { estimateOpenAiCost, readOpenAiResponse } from '../../src/generated-catalog/openai-response';

const prices = { inputPerMillion: 2, outputPerMillion: 10, searchPerCall: 0.01 };

describe('OpenAI component response accounting', () => {
  it('estimates input, reasoning/output and search together', () => {
    expect(estimateOpenAiCost({inputTokens: 48000, outputTokens: 13000, searchCalls: 2}, prices)).toBeCloseTo(0.246);
  });
  it('applies long-context price multipliers beyond the model threshold', () => {
    expect(estimateOpenAiCost({inputTokens:272001,outputTokens:1000,searchCalls:0},prices)).toBeCloseTo(1.103004);
  });
  it('counts search actions and uses provider usage', () => {
    const result = readOpenAiResponse({status:'completed', usage:{input_tokens:1000,output_tokens:200}, output:[
      {type:'web_search_call', action:{type:'search'}}, {type:'web_search_call', action:{type:'open_page'}},
      {type:'message', content:[{type:'output_text',text:'{}'}]},
    ]}, prices);
    expect(result.usage).toEqual({inputTokens:1000, outputTokens:200, searchCalls:1, estimatedDollars:0.014});
  });
  it('rejects missing usage, incomplete responses and refusal without exposing provider text', () => {
    expect(() => readOpenAiResponse({status:'incomplete', output:[]}, prices)).toThrow('Incomplete');
    expect(() => readOpenAiResponse({status:'completed', output:[{type:'message',content:[{type:'refusal',refusal:'secret'}]}]}, prices)).toThrow('refused');
    expect(() => readOpenAiResponse({status:'completed', output:[{type:'message',content:[{type:'output_text',text:'{}'}]}]}, prices)).toThrow('usage');
    expect(() => estimateOpenAiCost({inputTokens:NaN,outputTokens:1,searchCalls:0}, prices)).toThrow();
  });
});
