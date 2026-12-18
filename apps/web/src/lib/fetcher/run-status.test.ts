import { expect, it, vi } from 'vitest';
import { assessRun, needsRetry, retryProviders, runStatus } from './run-status';

const { logs, snapshots } = vi.hoisted(() => ({ logs: vi.fn(), snapshots: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    fetchRunLog: { findMany: logs },
    videoPricingSnapshot: { findMany: snapshots },
  },
}));

const result = { totalModels: 20, totalFlagged: 0, totalUnvalidated: 0, errors: [] };
const summary = { status: 'success', modelsVerified: 20, modelsFlagged: 0, errors: [] };
const start = new Date('2026-12-18T00:00:00Z');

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
