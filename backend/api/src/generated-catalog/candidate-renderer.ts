import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { assetBytes } from '../component-assets/asset-catalog';

export const CANDIDATE_VIEWS = ['top', 'bottom', 'front', 'rear', 'left', 'right', 'perspective'] as const;
export type CandidateViews = Record<(typeof CANDIDATE_VIEWS)[number], string> & Record<string, string>;

/** Browser executes the student application's actual model factory in an isolated page. */
async function runBrowserCandidate<T>(definition: unknown, operation: 'renderCandidate'|'validateLabCandidate'|'renderReference', timeoutMs: number): Promise<T> {
  const asset = (definition as any)?.engineering?.asset;
  const bytes = asset ? assetBytes(asset.sha256) : null;
  if (asset && !bytes) throw new Error('Candidate imported asset is missing or failed integrity checks');
  const entry = resolve(process.env.COMPONENT_RENDERER_ENTRY || resolve(process.cwd(), '../../frontend/student/src/lib/lab/verificationRenderer.ts'));
  const bundle = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'browser', format: 'iife', logLevel: 'silent' });
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.COMPONENT_CHROMIUM_PATH ? { executablePath: process.env.COMPONENT_CHROMIUM_PATH } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    timeout: timeoutMs,
  });
  const timer = setTimeout(() => { void browser.close(); }, timeoutMs);
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
    page.setDefaultTimeout(timeoutMs);
    // The render harness has no network access; candidate data never goes to a server.
    await page.route('**/*', route => route.abort());
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    // Page code is sent as source text: a serialized function would carry host-side coverage
    // instrumentation (undefined counters) into the isolated page.
    const call = {operation,input:operation === 'renderReference' ? definition : {definition, ...(bytes ? {assetBase64:bytes.toString('base64')} : {})}};
    return await page.evaluate(`(async value => {
      const fn = globalThis[value.operation];
      if (typeof fn !== 'function') throw new Error('Candidate browser operation unavailable');
      return fn(value.input);
    })(${JSON.stringify(call)})`) as T;
  } finally { clearTimeout(timer); await browser.close(); }
}
export async function renderReference(id: string, timeoutMs = 30000): Promise<CandidateViews> {
  return runBrowserCandidate<CandidateViews>({id},'renderReference',timeoutMs);
}
export async function renderCandidate(definition: unknown, timeoutMs = 30000): Promise<CandidateViews> {
  const images=await runBrowserCandidate<CandidateViews>(definition,'renderCandidate',timeoutMs);
  for (const view of CANDIDATE_VIEWS) if (!images[view] || !Buffer.from(images[view], 'base64').subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw new Error(`Invalid ${view} render`);
  return images;
}
export async function validateLabCandidate(definition: unknown, timeoutMs = 30000): Promise<{terminalCount:number;rotations:number;serialized:boolean}> {
  return runBrowserCandidate(definition,'validateLabCandidate',timeoutMs);
}
