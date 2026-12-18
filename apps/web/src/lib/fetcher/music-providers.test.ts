import { expect, it, vi } from 'vitest';
import { STATIC_MUSIC_PRICING } from 'pricetoken';
import { checkMusicSource, MUSIC_PROVIDERS, validateSoundverse } from './music-providers';
import { registryValidateCarriedMusic } from './music-store';
import { getCurrentMusicPricing, getCheapestMusicModel, getMusicProviderSummaries } from '../music-pricing-queries';

const { findMany, updateMany, query } = vi.hoisted(() => ({
  findMany: vi.fn(), updateMany: vi.fn(), query: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, musicPricingSnapshot: { findMany, updateMany } },
}));

it('schedules music pricing only for providers with current models', () => {
  const current = STATIC_MUSIC_PRICING.filter((model) => model.status !== 'deprecated');
  expect(new Set(Object.keys(MUSIC_PROVIDERS))).toEqual(new Set(current.map((model) => model.provider)));
});

it('preserves legacy Suno prices without recommending deprecated models', async () => {
  const createdAt = new Date('2026-01-01T00:00:00Z');
  const legacy = ['v4', 'v4.5', 'v4.5-plus', 'v4.5-all', 'v5'].map((version) => ({
    modelId: 'sunoapi-suno-' + version, provider: 'sunoapi', status: 'active',
    costPerMinute: 0.00375, source: 'seed', createdAt,
  }));
  const active = { ...legacy[0], modelId: 'elevenlabs-eleven-music', provider: 'elevenlabs', costPerMinute: 0.15 };
  query.mockResolvedValue([...legacy, active]);
  const models = await getCurrentMusicPricing();
  for (const model of legacy) {
    expect(models.find((m) => m.modelId === model.modelId)).toMatchObject({
      status: 'deprecated', costPerMinute: model.costPerMinute, lastUpdated: createdAt.toISOString(),
    });
    expect(model.status).toBe('active');
  }
  expect(await getCheapestMusicModel()).toMatchObject({ modelId: active.modelId, status: 'active' });
  expect(await getMusicProviderSummaries()).toEqual([expect.objectContaining({ id: 'elevenlabs' })]);
  query.mockResolvedValueOnce(legacy);
  expect(await getCheapestMusicModel('sunoapi')).toBeNull();
});

const table = 'Music generation operations: generate_music , similar_music ' +
  'Version Royalty-Free Standard Distribution Sync Master v5 / v6 / v7 / v8 ' +
  '$0.07 $0.11 $0.14 $0.28 $0.70 v9 $0.09 $0.14 $0.18 $0.35 $0.88 USD per track';

it('isolates instrumental generation and distinguishes an estimate from a duration limit', () => {
  const source = checkMusicSource('soundverse', 'Song generation $0.10 ' + table + ' Singing $0.09');
  expect(source).toBe(table);
  const model = { modelId: 'soundverse-music', displayName: 'Soundverse', costPerMinute: 0.0175,
    vocals: true, maxDuration: 240 };
  validateSoundverse(source, [model]);
  expect(model).toMatchObject({ vocals: false, pricingNote: expect.stringContaining('$0.07') });
  expect(model).not.toHaveProperty('maxDuration');
  expect(() => validateSoundverse(source, [{ ...model, costPerMinute: 0.0125 }])).toThrow();
  expect(() => validateSoundverse(source.replace('Royalty-Free', 'Other'), [model])).toThrow();
  expect(() => checkMusicSource('soundverse', 'Song generation $0.07')).toThrow();
});

it('rejects a login page before extraction and leaves other sources intact', () => {
  expect(() => checkMusicSource('sunoapi', 'Email Password Forgot password? Sign In')).toThrow(/sign-in/);
  expect(checkMusicSource('elevenlabs', 'Music $0.15')).toBe('Music $0.15');
});

it('keeps a carried SunoAPI rate unverified even when it matches the seed', async () => {
  findMany.mockResolvedValueOnce([{ id: 'old', provider: 'sunoapi', modelId: 'sunoapi-suno-v4',
    costPerMinute: 0.0075, source: 'carried', createdAt: new Date() }]);
  expect(await registryValidateCarriedMusic()).toEqual({ validated: 0, unvalidated: 1 });
  expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ['old'] } }, data: { confidence: 'low' } });
});
