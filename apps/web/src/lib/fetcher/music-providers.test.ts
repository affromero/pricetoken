import { expect, it, vi } from 'vitest';
import { checkMusicSource, validateSoundverse } from './music-providers';
import { registryValidateCarriedMusic } from './music-store';

const { findMany, updateMany } = vi.hoisted(() => ({ findMany: vi.fn(), updateMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { musicPricingSnapshot: { findMany, updateMany } },
}));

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
    costPerMinute: 0.0075 }]);
  expect(await registryValidateCarriedMusic()).toEqual({ validated: 0, unvalidated: 1 });
  expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ['old'] } }, data: { confidence: 'low' } });
});
