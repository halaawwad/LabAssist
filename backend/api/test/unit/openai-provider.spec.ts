import {OpenAiComponentProvider,openAiDiscovery,openAiStructuredClient,openAiInputPayload} from '../../src/generated-catalog/openai-provider';

const prices={inputPerMillion:2,outputPerMillion:10,searchPerCall:0.01};
const response=(text:string, extra:any[]=[])=>new Response(JSON.stringify({status:'completed',usage:{input_tokens:1200,output_tokens:300},output:[...extra,{type:'message',content:[{type:'output_text',text}]}]}),{status:200,headers:{'Content-Type':'application/json'}});
const ledger=()=>({claimCount:jest.fn(async()=>{}),recordCount:jest.fn(async()=>{}),reserve:jest.fn(async()=>{}),settle:jest.fn(async()=>{})});
const countResponse=()=>new Response(JSON.stringify({object:'response.input_tokens',input_tokens:1000}),{status:200});
const counted=(fn:()=>Promise<Response>)=>jest.fn(async(url:any)=>String(url).endsWith('/input_tokens')?countResponse():fn()) as unknown as typeof fetch;

it('counts the identical instructions, schema, tools, PDF and image payload without generating',async()=>{
  const budget=ledger(),transport=jest.fn(async()=>new Response(JSON.stringify({object:'response.input_tokens',input_tokens:4321}),{status:200})) as unknown as typeof fetch;
  const provider=new OpenAiComponentProvider('test-key',budget,prices,transport);
  const request={stage:'extraction' as const,model:'gpt-6.2-sol',instructions:'system',parts:[{text:'prompt'},{inlineData:{mimeType:'application/pdf',data:'JVBERi0='}},{inlineData:{mimeType:'image/png',data:'aW1hZ2U='}}],schema:{type:'object',properties:{}},searchCalls:1,maxOutputTokens:500};
  expect(await provider.countInputTokens(request)).toBe(4321);
  const [url,init]=(transport as jest.Mock).mock.calls[0];expect(url).toContain('/responses/input_tokens');
  expect(JSON.parse(init.body)).toEqual(openAiInputPayload(request));expect(budget.reserve).not.toHaveBeenCalled();
});

it('fails closed on malformed or unavailable token counts without exposing response content',async()=>{
  const budget=ledger(),transport=jest.fn(async()=>new Response(JSON.stringify({input_tokens:-1,error:'test-key'}),{status:200})) as unknown as typeof fetch;
  const provider=new OpenAiComponentProvider('test-key',budget,prices,transport);
  await expect(provider.countInputTokens({stage:'review',model:'gpt-6.2-sol',instructions:'x',parts:[],maxOutputTokens:100})).rejects.toThrow('Invalid OpenAI token count');
  expect(transport).toHaveBeenCalledTimes(1);expect(budget.reserve).not.toHaveBeenCalled();
});

it('sends actual PDF and image bytes through Responses with one reservation and no retry',async()=>{
  const budget=ledger(), transport=counted(async()=>response('{}'));
  const provider=new OpenAiComponentProvider('test-key',budget,prices,transport);
  const client=openAiStructuredClient(provider,'extraction');
  const result=await client.models.generateContent({model:'gpt-6.2-sol',contents:[{role:'user',parts:[{text:'extract'},{inlineData:{mimeType:'application/pdf',data:'JVBERi0='}},{inlineData:{mimeType:'image/png',data:'aW1hZ2U='}}]}],config:{systemInstruction:'test',responseJsonSchema:{type:'object',properties:{}},maxOutputTokens:1024}} as any);
  expect(result.text).toBe('{}');expect(transport).toHaveBeenCalledTimes(2);expect(budget.reserve.mock.invocationCallOrder[0]).toBeLessThan(budget.settle.mock.invocationCallOrder[0]!);
  expect(budget.reserve).toHaveBeenCalledWith('extraction',{inputTokens:1200,outputTokens:1127,searchCalls:0});
  const body=JSON.parse((transport as jest.Mock).mock.calls[1][1].body);
  expect(body.input[0].content[1].type).toBe('input_file');expect(body.input[0].content[2].type).toBe('input_image');
  expect(body.text.format.type).toBe('json_schema');expect(body.max_output_tokens).toBe(1024);
});

it('makes one bounded search and exposes only cited URLs as candidates',async()=>{
  const budget=ledger(),transport=counted(async()=>response('found',[{type:'web_search_call',action:{type:'search',sources:[{url:'https://maker.example/part',title:'Maker 123'}]}}]));
  const search=openAiDiscovery(new OpenAiComponentProvider('test-key',budget,prices,transport),'gpt-6.2-sol','Maker 123');
  expect((await search('first')).results[0]?.url).toBe('https://maker.example/part');await search('second');
  expect(transport).toHaveBeenCalledTimes(2);expect(JSON.parse((transport as jest.Mock).mock.calls[1][1].body).max_tool_calls).toBe(2);
  expect(budget.reserve).toHaveBeenCalledWith('discovery',{inputTokens:51600,outputTokens:1650,searchCalls:2});
});

it('stops before networking when the budget reservation fails',async()=>{
  const budget=ledger();budget.reserve.mockRejectedValue(new Error('budget exhausted'));
  const transport=counted(async()=>response('{}'));
  await expect(new OpenAiComponentProvider('test-key',budget,prices,transport).request({stage:'review',model:'gpt-6.2-sol',instructions:'review',parts:[],maxOutputTokens:100})).rejects.toThrow('budget exhausted');
  expect(transport).toHaveBeenCalledTimes(1);expect((transport as jest.Mock).mock.calls[0][0]).toContain('input_tokens');
  expect(budget.recordCount).toHaveBeenCalledWith('review',1000);
});

it('does not retry or settle an ambiguous timeout and never exposes transport error text',async()=>{
  const budget=ledger(),transport=counted(async()=>{throw new Error('test-key');});
  await expect(new OpenAiComponentProvider('test-key',budget,prices,transport).request({stage:'review',model:'gpt-6.2-sol',instructions:'review',parts:[],maxOutputTokens:100})).rejects.toThrow('outcome unknown');
  expect(transport).toHaveBeenCalledTimes(2);expect(budget.settle).not.toHaveBeenCalled();
});

it('does not retry a rate limit or expose the provider error body',async()=>{
  const budget=ledger(),transport=counted(async()=>new Response('test-key',{status:429}));
  const provider=new OpenAiComponentProvider('test-key',budget,prices,transport);
  await expect(provider.request({stage:'review',model:'gpt-6.2-sol',instructions:'review',parts:[],maxOutputTokens:100})).rejects.toThrow('HTTP 429');
  expect(transport).toHaveBeenCalledTimes(2);expect(budget.settle).not.toHaveBeenCalled();
});

it('rejects a response that contains a configured credential',async()=>{
  const budget=ledger(),transport=counted(async()=>response('test-key'));
  await expect(new OpenAiComponentProvider('test-key',budget,prices,transport).request({stage:'review',model:'gpt-6.2-sol',instructions:'review',parts:[],maxOutputTokens:100})).rejects.toThrow('contained a credential');
  expect(budget.settle).not.toHaveBeenCalled();
});
