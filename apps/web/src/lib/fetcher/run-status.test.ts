import { expect, it, vi } from 'vitest';
import { assessRun, needsRetry, retryProviders, runStatus } from './run-status';

const { logs, snapshots } = vi.hoisted(() => ({ logs: vi.fn(), snapshots: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    fetchRunLog: { findMany: logs },
    videoPricingSnapshot: { findMany: snapshots },
    avatarPricingSnapshot: { findMany: snapshots },
    sttPricingSnapshot: { findMany: snapshots },
  },
}));

const result = { totalModels: 20, totalFlagged: 0, totalUnvalidated: 0, errors: [] };
const summary = { status: 'success', modelsVerified: 20, modelsFlagged: 0, errors: [] };
const start = new Date('2026-12-18T00:00:00Z');

function pricingRows(rows: Record<string, unknown>[]) {
  snapshots.mockImplementationOnce(async ({ select }) =>
    rows.map(row => Object.fromEntries(Object.keys(select).map(key => [key, row[key]]))));
}

it.each([
  ['stt', 'assemblyai', 'assemblyai-stt-3-7', 'assemblyai-stt-3.7', { sttType: 'batch' }],
  ['avatar', 'fal', 'fal-veed-fabric-720p', 'fal-veed-fabric-1.0-720p',
    { resolution: '720p', avatarType: 'standard', lipSync: true, qualityMode: 'premium' }],
] as const)('uses verified %s equivalents when deciding completion and retries', async (
  category, provider, modelId, currentId, metadata,
) => {
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const carry = { ...metadata, provider, modelId, costPerMinute: 0.01, source: 'carried', createdAt: day };
  const verified = { ...carry, modelId: currentId, source: 'verified', agentTotal: 3 };
  const scoped = [{ provider: category + ':' + provider, totalExtracted: 1, error: null }];
  pricingRows([carry, verified]);
  logs.mockResolvedValueOnce(scoped);
  expect(await assessRun(category, day, result)).toEqual({ status: 'success', modelsFlagged: 0 });

  for (const change of [{ costPerMinute: 0.02 }, { agentTotal: null }, { sttType: 'streaming', lipSync: false }]) {
    pricingRows([carry, { ...verified, ...change }]);
    logs.mockResolvedValueOnce(scoped);
    expect((await retryProviders(category, day)).providers).toEqual(new Set([provider]));
  }
  pricingRows([carry, verified, { ...carry, source: 'flagged' }]);
  logs.mockResolvedValueOnce(scoped);
  expect(await assessRun(category, day, result)).toEqual({ status: 'partial', modelsFlagged: 1 });
  pricingRows([carry, verified]);
  logs.mockResolvedValueOnce([{ ...scoped[0], error: 'offline' }]);
  expect((await retryProviders(category, day)).providers).toEqual(new Set([provider]));
});

it('excludes historical HeyGen carries while keeping a disputed current tier', async () => {
  const row = { provider: 'heygen', createdAt: start, source: 'carried' };
  const history = ['heygen-translation-proofread', 'heygen-translation-speed']
    .map(modelId => ({ ...row, modelId }));
  const scoped = [{ provider: 'avatar:heygen', totalExtracted: 1, error: null }];
  pricingRows(history);
  logs.mockResolvedValueOnce(scoped);
  expect((await retryProviders('avatar', start)).providers.size).toBe(0);
  pricingRows([...history, { ...row, modelId: 'heygen-translation-speed-lip-sync', source: 'flagged' }]);
  logs.mockResolvedValueOnce(scoped);
  expect((await retryProviders('avatar', start)).providers).toEqual(new Set(['heygen']));
});

it('keeps older unresolved flags when a different provider passes on retry', async () => {
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const flag = { provider: 'pika', modelId: 'one', source: 'flagged', createdAt: day };
  const verified = { ...flag, source: 'verified', createdAt: new Date(day.getTime() + 1) };
  snapshots.mockResolvedValueOnce([flag]).mockResolvedValueOnce([flag, verified]);
  const scoped = [{ provider: 'video:pika', totalExtracted: 1, error: null }];
  logs.mockResolvedValueOnce(scoped).mockResolvedValueOnce(scoped);
  expect(await assessRun('video', day, result)).toEqual({ status: 'partial', modelsFlagged: 1 });
  expect(await assessRun('video', day, result)).toEqual({ status: 'success', modelsFlagged: 0 });
});

it('keeps a retry crossing UTC midnight incomplete', async () => {
  snapshots.mockResolvedValueOnce([]);
  logs.mockResolvedValueOnce([{ provider: 'video:pika', totalExtracted: 1, error: null }]);
  const day = new Date(Date.now() - 86_400_000);
  expect((await assessRun('video', day, result)).status).toBe('partial');
});

it('keeps a weekly run incomplete until every flag, carry and error clears', () => {
  expect(runStatus(result)).toBe('success');
  expect(runStatus({ ...result, totalFlagged: 2 })).toBe('partial');
  expect(runStatus({ ...result, totalUnvalidated: 1 })).toBe('partial');
  expect(runStatus({ ...result, errors: ['HTTP 429'] })).toBe('partial');
  expect(runStatus({ ...result, totalModels: 0 })).toBe('failed');
  expect(runStatus({ ...result, totalModels: 0, totalFlagged: 2 })).toBe('partial');
});

it('rechecks older success labels with flags or errors and respects manual resolution', () => {
  expect(needsRetry(summary)).toBe(false);
  expect(needsRetry({ ...summary, modelsFlagged: 2 })).toBe(true);
  expect(needsRetry({ ...summary, errors: ['unreachable'] })).toBe(true);
  expect(needsRetry({ ...summary, status: 'resolved', modelsFlagged: 1 })).toBe(false);
});

it('limits retries to providers with unresolved rows, failures or empty results', async () => {
  const row = { provider: 'pika', modelId: 'one', source: 'flagged', createdAt: start };
  snapshots.mockResolvedValueOnce([
    row, { ...row, source: 'verified', createdAt: new Date(start.getTime() + 1) },
    { ...row, provider: 'ltx', source: 'carried' },
    { ...row, provider: 'kling' }, { ...row, provider: 'kling' },
  ]);
  logs.mockResolvedValueOnce([
    { provider: 'video:pika', totalExtracted: 1, error: null },
    { provider: 'video:ltx', totalExtracted: 2, error: null },
    { provider: 'video:fal', totalExtracted: 0, error: null },
    { provider: 'video:runway', totalExtracted: 1, error: 'offline' },
  ]);
  expect(await retryProviders('video', start)).toEqual({
    providers: new Set(['ltx', 'kling', 'fal', 'runway']), flagged: 1, scoped: true,
  });
});

it('refuses to infer a whole provider list from an unscoped run', async () => {
  snapshots.mockResolvedValueOnce([]);
  logs.mockResolvedValueOnce([]);
  expect(await retryProviders('video', start)).toEqual({
    providers: new Set(), flagged: 0, scoped: false,
  });
});
