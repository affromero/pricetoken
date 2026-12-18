import { expect, it, vi } from 'vitest';
import { STATIC_IMAGE_PRICING } from 'pricetoken';
import { IMAGE_PRICING_PROVIDERS } from './image-providers';
import {
  carryForwardMissingImages, getKnownImageModelIds, registryValidateCarriedImages,
} from './image-store';
import {
  getCurrentImagePricing, getCheapestImageModel, getImageProviderSummaries,
} from '../image-pricing-queries';

const { query, findMany } = vi.hoisted(() => ({ query: vi.fn(), findMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, imagePricingSnapshot: { findMany } },
}));

const retired = STATIC_IMAGE_PRICING.filter((m) => ['openai', 'stability'].includes(m.provider));

it('keeps retired OpenAI and Stability prices without recommending them', async () => {
  const createdAt = new Date('2026-01-01T00:00:00Z');
  const legacy = retired.map((m) => ({
    ...m, createdAt, launchDate: null, status: 'active', source: 'verified',
  }));
  const active = { ...legacy[0], provider: 'google', modelId: 'imagen-4-standard', pricePerImage: 1 };
  query.mockResolvedValue([...legacy, active]);
  const rows = await getCurrentImagePricing();
  expect(legacy.filter((m) => m.provider === 'openai')).toHaveLength(11);
  expect(legacy.filter((m) => m.provider === 'stability').map((m) => m.modelId).sort()).toEqual([
    'sd-3.5-large', 'sd-3.5-large-turbo', 'stable-image-core', 'stable-image-ultra',
  ]);
  for (const model of legacy) {
    expect(rows.find((row) => row.modelId === model.modelId)).toMatchObject({
      status: 'deprecated', pricePerImage: model.pricePerImage, lastUpdated: createdAt.toISOString(),
    });
  }
  expect(await getImageProviderSummaries()).toEqual([expect.objectContaining({ id: 'google' })]);
  expect(await getCheapestImageModel()).toMatchObject({ modelId: active.modelId });
  query.mockResolvedValueOnce(legacy);
  expect(await getCheapestImageModel('openai')).toBeNull();
  query.mockResolvedValueOnce(legacy);
  expect(await getCheapestImageModel('stability')).toBeNull();
});

it('skips weekly collection, carry and validation for retired image IDs', async () => {
  expect(IMAGE_PRICING_PROVIDERS.openai).toBeUndefined();
  expect(IMAGE_PRICING_PROVIDERS.stability).toBeUndefined();
  findMany.mockResolvedValueOnce(retired);
  const known = await getKnownImageModelIds();
  expect(known.has('imagen-4-standard')).toBe(true);
  expect(known.has('fal-sd3')).toBe(true);
  expect(known.has('grok-imagine-image-2.0')).toBe(true);
  expect(known.has('grok-imagine-image-pro')).toBe(false);
  for (const model of retired) expect(known.has(model.modelId)).toBe(false);
  findMany.mockResolvedValueOnce(retired).mockResolvedValueOnce([]);
  expect(await carryForwardMissingImages()).toBe(0);
  findMany.mockResolvedValueOnce(retired.map(row => ({
    ...row, source: 'carried', createdAt: new Date(),
  })));
  expect(await registryValidateCarriedImages()).toEqual({ validated: 0, unvalidated: 0 });
});
