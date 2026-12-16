import { expect, it, vi } from 'vitest';
import { TTS_PROVIDERS, validateVoxtralRate } from './tts-providers';
import { TTS_SYSTEM_PROMPT } from './tts-system-prompt';
import { carryForwardMissingTts, getLatestTtsPricing } from './tts-store';

const { query, findMany } = vi.hoisted(() => ({ query: vi.fn(), findMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, ttsPricingSnapshot: { findMany } },
}));

it('requires a single Voxtral Mini TTS 3 rate in USD per million characters', () => {
  const source = '# Voxtral Mini TTS 3 Source: /models/voxtral-mini-tts-3-0 ' +
    '## Pricing | Type | USD | EUR | Unit | | --- | --- | --- | --- | | Input | $13 | 11.05€ | /M Chars |';
  const model = { modelId: 'mistral-voxtral-mini-tts-3', displayName: 'Voxtral Mini TTS 3', costPerMChars: 13 };
  expect(TTS_PROVIDERS.mistral).toMatchObject({
    url: 'https://docs.mistral.ai/llms/models/voxtral-mini-tts-3-0/llms.txt',
    requiresBrowser: false,
  });
  expect(() => validateVoxtralRate(source, [model])).not.toThrow();
  expect(() => validateVoxtralRate(source, [model, model])).toThrow();
  expect(() => validateVoxtralRate(source, [{ ...model, modelId: 'mistral-voxtral' }])).toThrow();
  expect(() => validateVoxtralRate(source, [{ ...model, costPerMChars: 11.05 }])).toThrow();
  expect(() => validateVoxtralRate(source.replace('/M Chars', '/Min'), [model])).toThrow();
});

it('preserves the old Voxtral rate separately from the Mini TTS 3 preview', async () => {
  const old = {
    provider: 'mistral', modelId: 'mistral-voxtral', costPerMChars: 16,
    status: 'active', source: 'seed', createdAt: new Date(),
  };
  query.mockResolvedValueOnce([old, {
    ...old, modelId: 'mistral-voxtral-mini-tts-3', status: 'preview', costPerMChars: 13,
  }]);
  const [legacy, preview] = await getLatestTtsPricing();
  expect(legacy).toMatchObject({ status: 'deprecated', costPerMChars: 16 });
  expect(preview).toMatchObject({ status: 'preview', costPerMChars: 13 });
  expect(old.status).toBe('active');
});

it('keeps the last PlayHT price deprecated without changing the original snapshot', async () => {
  const snapshot = {
    provider: 'playht', modelId: 'playht-2', costPerMChars: 30,
    status: 'active', source: 'seed', createdAt: new Date(),
  };
  query.mockResolvedValueOnce([snapshot, {
    ...snapshot, provider: 'openai', modelId: 'openai-tts-1', status: 'preview',
  }]);
  const [retired, current] = await getLatestTtsPricing();
  expect(retired).toMatchObject({ status: 'deprecated', costPerMChars: 30 });
  expect(snapshot.status).toBe('active');
  expect(current?.status).toBe('preview');
});

it('excludes PlayHT from weekly scraping and new carry-forward snapshots', async () => {
  expect(TTS_PROVIDERS.playht).toBeUndefined();
  expect(TTS_SYSTEM_PROMPT).not.toMatch(/playht/i);
  findMany.mockResolvedValueOnce([{ modelId: 'playht-2' }]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingTts()).toBe(0);
});
