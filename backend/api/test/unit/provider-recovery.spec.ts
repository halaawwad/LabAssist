import { recoveryClient } from '../../src/generated-catalog/provider-recovery';

describe('provider recovery', () => {
  it.each([1,2])('retries %i temporary failures before success', async failures => {
    const send=jest.fn(); for(let i=0;i<failures;i++) send.mockRejectedValueOnce({status:503});
    send.mockResolvedValueOnce({text:'ok'}); let count=0;
    const client=recoveryClient({models:{generateContent:send}} as any,async()=>++count);
    expect((await client.models.generateContent({model:'test',contents:'x'})).text).toBe('ok');
    expect(send).toHaveBeenCalledTimes(failures+1);
  });
  it('does not retry permanent errors or exceed three attempts',async()=>{
    const send=jest.fn().mockRejectedValue({status:503}); let count=0;
    const client=recoveryClient({models:{generateContent:send}} as any,async()=>++count);
    await expect(client.models.generateContent({model:'test',contents:'x'})).rejects.toEqual({status:503});
    expect(send).toHaveBeenCalledTimes(3);
    send.mockClear().mockRejectedValue({status:401}); count=0;
    await expect(client.models.generateContent({model:'test',contents:'x'})).rejects.toEqual({status:401});
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('does not retry before a provider Retry-After longer than the operation budget',async()=>{
    const headers={get:()=> '60'}, send=jest.fn().mockRejectedValue({status:503,headers}); let count=0;
    const client=recoveryClient({models:{generateContent:send}} as any,async()=>++count);
    await expect(client.models.generateContent({model:'test',contents:'x'})).rejects.toEqual({status:503,headers});
    expect(send).toHaveBeenCalledTimes(1);
  });
});
