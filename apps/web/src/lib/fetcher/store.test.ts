import { expect, it, vi } from 'vitest';
import {
  carryForwardMissing,
  getKnownModelIds,
  getLatestPricing,
  registryValidateCarried,
} from './store';

const { query, findMany } = vi.hoisted(() => ({ query: vi.fn(), findMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, modelPricingSnapshot: { findMany } },
}));

const retired = [{ modelId: 'qwen3-max' }, { modelId: 'qwq-32b' }];

it('keeps historical Qwen rates and timestamps while retiring both listings', async () => {
  const createdAt = new Date('2026-10-01T00:00:00Z');
  const entries = retired.map(({ modelId }) => ({
    modelId, provider: 'qwen', status: 'active', source: 'verified',
    inputPerMTok: 1, outputPerMTok: 2, createdAt,
  }));
  query.mockResolvedValueOnce(entries);
  const models = await getLatestPricing('qwen');
  expect(models).toHaveLength(2);
  for (const model of models) {
    expect(model).toMatchObject({
      status: 'deprecated', inputPerMTok: 1, outputPerMTok: 2,
      lastUpdated: createdAt.toISOString(),
    });
  }
});

it('does not renew or validate retired prices even when a carried row exists', async () => {
  findMany.mockResolvedValueOnce(retired).mockResolvedValueOnce([]);
  expect(await carryForwardMissing()).toBe(0);
  findMany.mockResolvedValueOnce(retired);
  expect(await registryValidateCarried()).toEqual({ validated: 0, unvalidated: 0 });
});

it('excludes the retired aliases from extraction while retaining other IDs', async () => {
  findMany.mockResolvedValueOnce([...retired, { modelId: 'new-model' }]);
  const known = await getKnownModelIds();
  expect(known.has('new-model')).toBe(true);
  for (const { modelId } of retired) expect(known.has(modelId)).toBe(false);
});
