import { type NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { PATCH } from './route';

vi.mock('@/lib/fetcher-config', () => ({
  getFetcherConfig: async () => ({ extractionProvider: 'claude-code', extractionModel: 'sonnet' }),
  updateFetcherConfig: async (data: unknown) => data,
}));

vi.mock('@/lib/fetcher/ai-registry', () => ({
  usesLocalBridge: true,
  EXTRACTION_PROVIDERS: { 'claude-code': {}, codex: {} },
  getProviderCatalog: async () => ({
    'claude-code': { models: [{ id: 'sonnet' }] },
    codex: { models: [{ id: 'luna' }] },
  }),
}));

function patch(body: unknown) {
  return PATCH({ json: async () => body } as NextRequest);
}

describe('local model settings', () => {
  it('accepts a matching provider and model', async () => {
    const pair = { extractionProvider: 'codex', extractionModel: 'luna' };
    expect(await (await patch(pair)).json()).toEqual({ data: pair });
  });

  it.each([
    { extractionProvider: 'codex' },
    { extractionProvider: 'constructor' },
    { extractionModel: 'luna' },
    { verificationAgents: [{ provider: 'codex', model: 'sonnet' }] },
    { arbitratorAgent: { provider: 'claude-code', model: 'luna' } },
  ])('rejects mismatched selections %j', async invalid => {
    expect((await patch(invalid)).status).toBe(400);
  });
});
