import { expect, it, vi } from 'vitest';
import { carryForwardMissingVideo, getLatestVideoPricing } from './video-store';
import { VIDEO_SYSTEM_PROMPT } from './video-system-prompt';

const { query, findMany } = vi.hoisted(() => ({ query: vi.fn(), findMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, videoPricingSnapshot: { findMany } },
}));

it('preserves direct Veo history and leaves reseller pricing available', async () => {
  const snapshot = {
    provider: 'veo', modelId: 'veo-3.1-1080p', costPerMinute: 24,
    status: 'active', source: 'seed', createdAt: new Date(),
  };
  query.mockResolvedValueOnce([snapshot, {
    ...snapshot, provider: 'fal', modelId: 'fal-veo3-1080p',
  }]);
  const [direct, reseller] = await getLatestVideoPricing();
  expect(direct).toMatchObject({ status: 'deprecated', costPerMinute: 24 });
  expect(snapshot.status).toBe('active');
  expect(reseller?.status).toBe('active');
});

it('does not renew discontinued Gemini API video prices', async () => {
  expect(VIDEO_SYSTEM_PROMPT).not.toContain('veo-3.1-');
  expect(VIDEO_SYSTEM_PROMPT).toContain('fal-veo3-1080p');
  findMany.mockResolvedValueOnce([
    { modelId: 'veo-3.1-1080p' }, { modelId: 'veo-3.1-4k' },
  ]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingVideo()).toBe(0);
});
