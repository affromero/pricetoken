import { expect, it, vi } from 'vitest';
import { TTS_PROVIDERS } from './tts-providers';
import { TTS_SYSTEM_PROMPT } from './tts-system-prompt';
import { carryForwardMissingTts, getLatestTtsPricing } from './tts-store';

const { query, findMany } = vi.hoisted(() => ({ query: vi.fn(), findMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, ttsPricingSnapshot: { findMany } },
}));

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
