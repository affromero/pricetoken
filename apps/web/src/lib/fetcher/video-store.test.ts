import { expect, it, vi } from 'vitest';
import { STATIC_VIDEO_PRICING } from 'pricetoken';
import { getVideoPriceHistory, carryForwardMissingVideo, getLatestVideoPricing, saveVideoSnapshots, seedVideoFromStatic } from './video-store';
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

it('preserves the four direct Sora prices without renewing or seeding them', async () => {
  const direct = STATIC_VIDEO_PRICING.filter((m) => m.provider === 'sora');
  expect(direct.map((m) => m.modelId).sort()).toEqual([
    'sora2-720p', 'sora2-pro-1024p', 'sora2-pro-1080p', 'sora2-pro-720p',
  ]);
  expect(direct.every((m) => m.status === 'deprecated')).toBe(true);
  expect(VIDEO_SYSTEM_PROMPT).not.toContain('- Sora:');
  expect(VIDEO_SYSTEM_PROMPT).toContain('fal-sora2-720p');
  const reseller = STATIC_VIDEO_PRICING.find((m) => m.modelId === 'fal-sora2-720p')!;
  expect(reseller.status).toBe('active');
  const snapshots = [...direct, reseller].map((m) => ({
    ...m, status: 'active' as const, createdAt: new Date(),
    launchDate: m.launchDate ? new Date(m.launchDate) : null,
  }));
  query.mockResolvedValueOnce(snapshots);
  const prices = await getLatestVideoPricing();
  expect(prices.map((m) => [m.modelId, m.costPerMinute, m.status])).toEqual(
    [...direct, reseller].map((m) => [m.modelId, m.costPerMinute, m.status])
  );
  findMany.mockResolvedValueOnce(direct).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingVideo()).toBe(0);
  expect(await seedVideoFromStatic(direct)).toBe(0);
  await expect(saveVideoSnapshots('sora', [{
    modelId: 'sora2-720p', displayName: 'Sora 2', costPerMinute: 6,
  }])).rejects.toThrow('retired video model');
});

it('does not renew discontinued Gemini API video prices', async () => {
  expect(VIDEO_SYSTEM_PROMPT).not.toContain('veo-3.1-');
  expect(VIDEO_SYSTEM_PROMPT).toContain('fal-veo3-1080p');
  findMany.mockResolvedValueOnce([
    { modelId: 'veo-3.1-1080p' }, { modelId: 'veo-3.1-4k' },
  ]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingVideo()).toBe(0);
});

it('keeps direct Luma history without carrying prices or excluding resellers', async () => {
  const row = {
    provider: 'luma', modelId: 'luma-ray2-720p', displayName: 'Ray 2',
    costPerMinute: 3, source: 'seed', createdAt: new Date(),
  };
  const reseller = { ...row, provider: 'fal', modelId: 'fal-luma-ray2' };
  query.mockResolvedValueOnce([row, reseller]);
  expect(await getLatestVideoPricing()).toMatchObject([{ modelId: reseller.modelId }]);
  findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingVideo()).toBe(0);
  findMany.mockResolvedValueOnce([row]);
  expect(await getVideoPriceHistory(30, { modelId: row.modelId })).toMatchObject([
    { modelId: row.modelId, history: [{ costPerMinute: 3 }] },
  ]);
});
