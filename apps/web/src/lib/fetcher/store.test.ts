import { expect, it, vi } from 'vitest';
import {
  carryForwardMissing,
  fetchRunHistory,
  getKnownModelIds,
  getLatestPricing,
  pendingCarries,
  registryValidateCarried,
} from './store';

type LogRow = { provider: string; modelsFound: string[]; error?: string };
const { query, findMany, logs } = vi.hoisted(() => ({
  query: vi.fn(), findMany: vi.fn(), logs: new Array<LogRow>(),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    $queryRaw: query,
    modelPricingSnapshot: { findMany },
    fetchRunLog: {
      create: async ({ data }: { data: LogRow }) => {
        logs.unshift(data);
        return data;
      },
      findFirst: async ({ where }: { where: { provider: string; error?: null } }) =>
        logs.find(row => row.provider === where.provider &&
          (where.error === undefined || row.error == null)) ?? null,
    },
  },
}));

it('isolates successes and errors across categories and ignores ambiguous legacy history', async () => {
  logs.unshift({ provider: 'shared', modelsFound: ['old'] });
  const image = fetchRunHistory('image', 'shared');
  image.record([{ modelId: 'photo' }]);
  await image.success([], ['photo']);
  for (const category of ['tts', 'stt', 'text', 'music', 'avatar', 'video'] as const) {
    const run = fetchRunHistory(category, 'shared');
    expect(await run.latest()).toBeNull();
    await run.failure('unavailable');
    expect(await run.latest()).toMatchObject({
      provider: category + ':shared', error: 'unavailable', totalExtracted: 0,
    });
  }
  expect(await image.latest()).toMatchObject({ provider: 'image:shared', modelsFound: ['photo'] });
});

it('counts approvals from each review stage once when comparing provider runs', async () => {
  const previous = fetchRunHistory('video', 'studio');
  previous.record([{ modelId: 'retry' }, { modelId: 'removed' }]);
  await previous.success([], []);
  await fetchRunHistory('video', 'studio').failure('timeout');
  const next = fetchRunHistory('video', 'studio');
  expect((await next.latest())?.error).toBe('timeout');
  next.record([{ modelId: 'first' }]);
  next.record([{ modelId: 'retry' }]);
  next.record([{ modelId: 'arbitrated' }, { modelId: 'retry' }]);
  const { missing, newModels } = await next.changes();
  await next.success(missing, newModels);
  expect(await next.latest()).toMatchObject({
    modelsFound: ['first', 'retry', 'arbitrated'], totalExtracted: 3,
    modelsMissing: ['removed'], modelsNew: ['first', 'arbitrated'],
  });
});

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
  findMany.mockResolvedValueOnce(retired.map(row => ({
    ...row, provider: 'qwen', source: 'carried', createdAt: new Date(),
  })));
  expect(await registryValidateCarried()).toEqual({ validated: 0, unvalidated: 0 });
});

it('requires a unique later verification for the same model and provider', () => {
  const carry = { provider: 'vendor', modelId: 'model', source: 'carried', createdAt: new Date(10) };
  const verified = { ...carry, source: 'verified', createdAt: new Date(20) };
  const other = { ...carry, provider: 'elsewhere' };
  const sibling = { ...carry, modelId: 'other' };
  expect(pendingCarries([verified, other, carry, sibling])).toEqual([other, sibling]);
  for (const conflict of [
    verified,
    { ...verified, source: 'flagged' },
    { ...verified, source: 'admin', createdAt: new Date(30) },
  ]) {
    expect(pendingCarries([conflict, carry, verified])).toEqual([carry]);
  }
  expect(pendingCarries([carry, { ...verified, createdAt: new Date(10) }])).toEqual([carry]);
  expect(pendingCarries([carry, { ...verified, createdAt: new Date(5) }])).toEqual([carry]);
});

it('excludes the retired aliases from extraction while retaining other IDs', async () => {
  findMany.mockResolvedValueOnce([...retired, { modelId: 'new-model' }]);
  const known = await getKnownModelIds();
  expect(known.has('new-model')).toBe(true);
  for (const { modelId } of retired) expect(known.has(modelId)).toBe(false);
});
