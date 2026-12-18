import { expect, it, vi } from 'vitest';
import { STATIC_AVATAR_PRICING } from 'pricetoken';
import {
  carryForwardMissingAvatar, getAvatarPriceHistory, getLatestAvatarPricing,
  registryValidateCarriedAvatar, saveAvatarSnapshots, seedAvatarFromStatic,
} from './avatar-store';

const { query, findMany } = vi.hoisted(() => ({ query: vi.fn(), findMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, avatarPricingSnapshot: { findMany } },
}));

const proofread = {
  modelId: 'heygen-translation-proofread', provider: 'heygen', displayName: 'Proofread',
  costPerMinute: 0.57, source: 'carried', createdAt: new Date('2026-12-18T00:00:00Z'),
};

it('keeps past Proofread rows in history without quoting them as a standalone rate', async () => {
  const audio = { ...proofread, modelId: 'heygen-translation-speed', displayName: 'Speed' };
  query.mockResolvedValueOnce([proofread, audio]);
  expect(await getLatestAvatarPricing('heygen')).toMatchObject([{ modelId: audio.modelId }]);
  findMany.mockResolvedValueOnce([proofread]);
  expect(await getAvatarPriceHistory(30, { modelId: proofread.modelId })).toMatchObject([
    { modelId: proofread.modelId, history: [{ date: '2026-12-18', costPerMinute: 0.57 }] },
  ]);
});

it('does not recreate Proofread from extraction, static seed or a missing weekly row', async () => {
  expect(await saveAvatarSnapshots('heygen', [proofread])).toBe(0);
  findMany.mockResolvedValueOnce([]);
  const seed = STATIC_AVATAR_PRICING.filter(row => row.modelId === proofread.modelId);
  expect(seed).toHaveLength(1);
  expect(await seedAvatarFromStatic(seed)).toBe(0);
  findMany.mockResolvedValueOnce([proofread]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingAvatar()).toBe(0);
  findMany.mockResolvedValueOnce([proofread]);
  expect(await registryValidateCarriedAvatar()).toEqual({ validated: 0, unvalidated: 0 });
});
