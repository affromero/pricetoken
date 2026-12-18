import { assessRun } from '@/lib/fetcher/run-status';
import { prisma } from '@/lib/prisma';
import { runMusicFetch } from '@/lib/fetcher/run-music-fetch';
import { deleteByPattern } from '@/lib/redis';
import { apiSuccess, apiError } from '@/lib/api-response';
import { getFetcherConfig } from '@/lib/fetcher-config';

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return apiError('Unauthorized', 401);
  }

  const config = await getFetcherConfig();
  if (!config.enabled) {
    return apiSuccess({ status: 'skipped', message: 'Fetcher disabled via admin config' });
  }

  try {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const result = await runMusicFetch();

    const { status, modelsFlagged } = await assessRun('music', start, result);

    const verificationCost = await getRecentMusicVerificationCost();

    await prisma.fetchRunSummary.create({
      data: {
        category: 'music',
        status,
        providersRun: result.verificationResults.size + result.errors.length,
        modelsVerified: result.totalModels,
        modelsFlagged,
        verificationCost,
        errors: result.errors,
      },
    });

    await deleteByPattern('pt:cache:music:*').catch(() => {});

    return apiSuccess({
      status,
      modelsVerified: result.totalModels,
      modelsFlagged,
      errors: result.errors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    await prisma.fetchRunSummary.create({
      data: {
        category: 'music',
        status: 'failed',
        providersRun: 0,
        modelsVerified: 0,
        modelsFlagged: 0,
        verificationCost: 0,
        errors: [message],
      },
    });

    return apiError(`Music fetch failed: ${message}`, 500);
  }
}

async function getRecentMusicVerificationCost(): Promise<number> {
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  const result = await prisma.apiUsageLog.aggregate({
    _sum: { costUsd: true },
    where: {
      createdAt: { gte: fiveMinAgo },
      operation: 'music_verification',
    },
  });
  return result._sum.costUsd ?? 0;
}
