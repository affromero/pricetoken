import { prisma } from '@/lib/prisma';
import { pendingCarries, type PricingCategory } from './store';

interface Summary {
  status: string;
  modelsVerified: number;
  modelsFlagged: number;
  errors: string[];
}

export function needsRetry(run: Summary) {
  return run.status === 'partial' || run.status === 'failed' ||
    (run.status === 'success' && (run.modelsVerified <= 0 ||
      run.modelsFlagged > 0 || run.errors.length > 0));
}

interface RunResult {
  totalModels: number;
  totalFlagged: number;
  totalUnvalidated: number;
  errors: string[];
}

export function runStatus(result: RunResult) {
  if (result.totalFlagged || result.totalUnvalidated) return 'partial';
  if (!result.totalModels) return 'failed';
  return result.errors.length ? 'partial' : 'success';
}

async function outstanding(category: PricingCategory, start: Date) {
  const query = {
    where: { createdAt: { gte: start, lt: new Date(start.getTime() + 86_400_000) } },
    select: { provider: true, modelId: true, source: true, createdAt: true },
  } as const;
  const fetchRows = {
    text: () => prisma.modelPricingSnapshot.findMany(query),
    image: () => prisma.imagePricingSnapshot.findMany(query),
    video: () => prisma.videoPricingSnapshot.findMany(query),
    avatar: () => prisma.avatarPricingSnapshot.findMany(query),
    music: () => prisma.musicPricingSnapshot.findMany(query),
    stt: () => prisma.sttPricingSnapshot.findMany(query),
    tts: () => prisma.ttsPricingSnapshot.findMany(query),
  };
  const rows = await fetchRows[category]();
  const flags = pendingCarries(rows, 'flagged');
  const providers = new Set([...flags, ...pendingCarries(rows)].map(row => row.provider));
  const flagged = new Set(flags.map(row => JSON.stringify([row.provider, row.modelId]))).size;
  return { providers, flagged };
}

export async function retryProviders(category: PricingCategory, start: Date) {
  const prefix = category + ':';
  const { providers, flagged } = await outstanding(category, start);
  const runs = await prisma.fetchRunLog.findMany({
    where: {
      provider: { startsWith: prefix },
      createdAt: { gte: start, lt: new Date(start.getTime() + 86_400_000) },
    },
    orderBy: { createdAt: 'desc' },
    distinct: ['provider'],
    select: { provider: true, totalExtracted: true, error: true },
  });
  for (const run of runs) {
    if (run.error || !run.totalExtracted) providers.add(run.provider.slice(prefix.length));
  }
  return { providers, flagged, scoped: runs.length > 0 };
}

export async function assessRun(category: PricingCategory, start: Date, result: RunResult) {
  const remaining = await retryProviders(category, start);
  const modelsFlagged = Math.max(result.totalFlagged, remaining.flagged);
  const status = runStatus({ ...result, totalFlagged: modelsFlagged });
  const crossedMidnight = Date.now() >= start.getTime() + 86_400_000;
  if (status === 'success' && (crossedMidnight || !remaining.scoped || remaining.providers.size)) {
    return { status: 'partial', modelsFlagged };
  }
  return { status, modelsFlagged };
}
