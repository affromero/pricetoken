import { expect, it, vi } from 'vitest';
import { STATIC_AVATAR_PRICING } from 'pricetoken';
import {
  carryForwardMissingAvatar, getAvatarPriceHistory, getLatestAvatarPricing,
  registryValidateCarriedAvatar, saveAvatarSnapshots, seedAvatarFromStatic,
} from './avatar-store';

const { query, findMany, updateMany, findFirst, createMany } = vi.hoisted(() => ({
  query: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), createMany: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, avatarPricingSnapshot: { findMany, updateMany, findFirst, createMany } },
}));

const ltx = STATIC_AVATAR_PRICING.find(row => row.modelId === 'fal-ltx2.3-a2v-1080p')!;

async function copyMissing(overrides: Partial<typeof ltx> = {}, source = 'admin') {
  const old = Object.freeze({
    ...ltx, lipSync: null, ...overrides, source, createdAt: new Date(Date.now() - 3_600_000),
  });
  findMany.mockResolvedValueOnce([old]).mockResolvedValueOnce([]);
  findFirst.mockResolvedValueOnce(old).mockResolvedValueOnce(old);
  createMany.mockResolvedValueOnce({ count: 1 });
  expect(await carryForwardMissingAvatar()).toBe(1);
  return createMany.mock.lastCall![0].data[0];
}

it.each(['admin', 'seed'])('restores missing FAL LTX metadata on a new %s copy before validation', async source => {
  expect(await copyMissing({}, source)).toMatchObject({
    modelId: ltx.modelId, lipSync: true, costPerMinute: 6, source: 'carried',
  });
});

it('leaves conflicting, unrelated or unreviewed avatar metadata alone', async () => {
  expect(await copyMissing({ lipSync: false })).toMatchObject({ lipSync: false });
  for (const change of [
    { modelId: 'unrelated' }, { provider: 'other' }, { maxDuration: 10 },
    { resolution: '720p' }, { costPerMinute: 7 }, { qualityMode: 'premium' },
    { avatarType: 'translation' }, { status: 'deprecated' },
  ] as const) {
    expect(await copyMissing(change)).toMatchObject({ lipSync: null });
  }
  for (const source of ['flagged', 'verified', 'carried']) {
    expect(await copyMissing({}, source)).toMatchObject({ lipSync: null });
  }
});

it('only promotes a carried rate for the same provider and avatar tier', async () => {
  const entry = STATIC_AVATAR_PRICING.find(row => row.modelId === 'heygen-translation-precision')!;
  const carry = { ...entry, source: 'carried', createdAt: new Date(), agentTotal: null };
  const rows = [
    { ...carry, id: 'match' },
    { ...carry, id: 'provider', provider: 'another' },
    { ...carry, id: 'audio', lipSync: false },
    { ...carry, id: 'missing', lipSync: null },
    { ...carry, id: 'type', avatarType: 'standard' },
    { ...carry, id: 'quality', qualityMode: 'premium' },
    { ...carry, id: 'resolution', resolution: '480p' },
    { ...carry, id: 'rate', costPerMinute: entry.costPerMinute + 1 },
  ];
  findMany.mockResolvedValueOnce(rows);
  updateMany.mockImplementation(({ where, data }) => {
    for (const row of rows) {
      if (where.id.in.includes(row.id)) Object.assign(row, data);
    }
  });
  expect(await registryValidateCarriedAvatar()).toEqual({ validated: 1, unvalidated: 7 });
  expect(rows[0]).toMatchObject({ source: 'admin', confidence: 'high' });
  for (const row of rows.slice(1)) {
    expect(row).toMatchObject({ source: 'carried', confidence: 'low' });
  }
});

it('quotes both Speed tiers separately and keeps historical IDs out of static pricing', () => {
  const tiers = STATIC_AVATAR_PRICING.filter(row => row.modelId.startsWith('heygen-translation-'));
  expect(tiers.map(row => [row.modelId, row.lipSync, row.costPerMinute]).sort()).toEqual([
    ['heygen-translation-precision', true, 1.5],
    ['heygen-translation-speed-audio-only', false, 0.57],
    ['heygen-translation-speed-lip-sync', true, 0.81],
  ]);
});

const proofread = {
  modelId: 'heygen-translation-proofread', provider: 'heygen', displayName: 'Proofread',
  costPerMinute: 0.57, source: 'carried', createdAt: new Date('2026-12-18T00:00:00Z'),
};

it('keeps past Proofread rows in history without quoting them as a standalone rate', async () => {
  const audio = { ...proofread, modelId: 'heygen-translation-speed-audio-only', displayName: 'Speed' };
  query.mockResolvedValueOnce([proofread, { ...proofread, modelId: 'heygen-translation-speed' }, audio]);
  expect(await getLatestAvatarPricing('heygen')).toMatchObject([{ modelId: audio.modelId }]);
  findMany.mockResolvedValueOnce([proofread]);
  expect(await getAvatarPriceHistory(30, { modelId: proofread.modelId })).toMatchObject([
    { modelId: proofread.modelId, history: [{ date: '2026-12-18', costPerMinute: 0.57 }] },
  ]);
});

it('does not recreate Proofread from extraction, static seed or a missing weekly row', async () => {
  expect(await saveAvatarSnapshots('heygen', [proofread])).toBe(0);
  findMany.mockResolvedValueOnce([]);
  const seed = [{ ...STATIC_AVATAR_PRICING[0]!, modelId: proofread.modelId }];
  expect(seed).toHaveLength(1);
  expect(await seedAvatarFromStatic(seed)).toBe(0);
  findMany.mockResolvedValueOnce([proofread]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingAvatar()).toBe(0);
  findMany.mockResolvedValueOnce([proofread]);
  expect(await registryValidateCarriedAvatar()).toEqual({ validated: 0, unvalidated: 0 });
});
