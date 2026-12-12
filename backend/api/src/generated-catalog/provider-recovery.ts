import type { AiClient } from '../suggest/aiEngine';
import { ApiError } from '@google/genai';

/** Retry a single logical operation at most twice, reserving every request before sending. */
export function recoveryClient(client: AiClient, reserve: () => Promise<number>, onRetry?: (attempt: number, delayMs:number) => Promise<void>): AiClient {
  return { models: { generateContent: (async (request: any) => {
    for (;;) {
      const attempt = await reserve();
      const fallback = process.env.COMPONENT_GEMINI_FALLBACK_MODEL?.trim();
      // The SDK normally discards response headers when it creates ApiError. Preserve
      // Retry-After on 503 without logging the response, URL, or credentials.
      const fetchWithRetryAfter: typeof fetch = async (input, init) => {
        const response=await fetch(input,init);
        if (response.status===503 && response.headers.has('retry-after')) {
          const error=new ApiError({status:503,message:await response.text()}) as ApiError & {headers:Headers};
          error.headers=response.headers; throw error;
        }
        return response;
      };
      const actual = {...request,...(attempt === 3 && fallback ? {model:fallback} : {}),config:{...request.config,httpOptions:{...request.config?.httpOptions,fetch:fetchWithRetryAfter,retryOptions:{attempts:1}}}};
      try { return await client.models.generateContent(actual); }
      catch (error) {
        const status = (error as any)?.status ?? (error as any)?.response?.status;
        if (status !== 503 || attempt >= 3 || request.config?.abortSignal?.aborted) throw error;
        const headers = (error as any)?.response?.headers ?? (error as any)?.headers;
        const retryAfter = typeof headers?.get === 'function' ? headers.get('retry-after') : headers?.['retry-after'];
        const seconds = Number(retryAfter);
        const retryMs = retryAfter ? (Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now()) : 0;
        const delay = Math.max(250 * 2 ** (attempt - 1) + Math.random() * 250, Number.isFinite(retryMs) ? retryMs : 0);
        // Never retry earlier than Retry-After; a longer delay is left to a later job.
        if (delay > 30000) throw error;
        await onRetry?.(attempt + 1, delay);
        await new Promise<void>((resolve, reject) => {
          const signal = request.config?.abortSignal as AbortSignal | undefined;
          if (signal?.aborted) { reject(new Error('Provider request aborted')); return; }
          const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, delay);
          const abort = () => { clearTimeout(timer); reject(new Error('Provider request aborted')); };
          signal?.addEventListener('abort', abort, {once:true});
        });
      }
    }
  }) as AiClient['models']['generateContent'] } };
}
