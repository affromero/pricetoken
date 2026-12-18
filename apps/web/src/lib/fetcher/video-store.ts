import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { VideoModelPricing, VideoModelHistory, VideoPriceHistoryPoint } from 'pricetoken';
import { STATIC_VIDEO_PRICING } from 'pricetoken';
import type { ExtractedVideoModel } from './video-extractor';
import { carrySource, findOriginalSnapshot, pendingCarries, type RegistryValidationResult } from './store';
import { computeConfidenceScore, confidenceLevelFromScore, computeFreshness } from '@/lib/confidence';

function currentVideo(model: { modelId: string }): boolean {
  return !model.modelId.startsWith('luma-');
}

// Retire exact registry IDs so independent reseller listings keep their own status.
const retiredModels = new Set(
  STATIC_VIDEO_PRICING.filter((m) => m.status === 'deprecated')
    .map((m) => m.modelId)
);

export async function saveVideoSnapshots(
  provider: string,
  models: ExtractedVideoModel[],
  source: string = 'fetched',
  confidence: 'high' | 'low' = 'high',
  agentTotal?: number
): Promise<number> {
  models = models.filter(currentVideo);
  if (models.length === 0) return 0;
  const retired = models.find((m) => retiredModels.has(m.modelId));
  if (retired) throw new Error(`Cannot renew retired video model ${retired.modelId}`);

  // Look up prior snapshots to preserve launchDate and inputType
  const priorSnapshots = await prisma.$queryRaw<
    Array<{ modelId: string; launchDate: Date | null; inputType: string | null }>
  >`
    SELECT DISTINCT ON ("modelId") "modelId", "launchDate", "inputType"
    FROM "VideoPricingSnapshot"
    WHERE "provider" = ${provider}
    ORDER BY "modelId", "createdAt" DESC
  `;
  const priorByModel = new Map(priorSnapshots.map((s) => [s.modelId, s]));

  const data = models.map((m) => ({
    modelId: m.modelId,
    provider,
    displayName: m.displayName,
    costPerMinute: m.costPerMinute,
    inputType: m.inputType ?? priorByModel.get(m.modelId)?.inputType ?? null,
    resolution: m.resolution ?? null,
    maxDuration: m.maxDuration ?? null,
    qualityMode: m.qualityMode ?? null,
    source,
    status: m.status ?? null,
    confidence,
    agentApprovals: 'agentApprovals' in m ? (m as unknown as { agentApprovals: number }).agentApprovals : null,
    agentTotal: agentTotal ?? null,
    launchDate: m.launchDate ? new Date(m.launchDate) : priorByModel.get(m.modelId)?.launchDate ?? null,
  }));

  const result = await prisma.videoPricingSnapshot.createMany({ data });
  return result.count;
}

export async function getLatestVideoPricing(provider?: string): Promise<VideoModelPricing[]> {
  const where = provider ? Prisma.sql`WHERE "provider" = ${provider}` : Prisma.empty;
  const staticLaunchDates = new Map(
    STATIC_VIDEO_PRICING.filter((m) => m.launchDate).map((m) => [m.modelId, m.launchDate!])
  );

  const staticInputTypes = new Map(
    STATIC_VIDEO_PRICING.filter((m) => m.inputType).map((m) => [m.modelId, m.inputType!])
  );

  const snapshots = await prisma.$queryRaw<
    Array<{
      modelId: string;
      provider: string;
      displayName: string;
      costPerMinute: number;
      inputType: string | null;
      resolution: string | null;
      maxDuration: number | null;
      qualityMode: string | null;
      source: string;
      status: string | null;
      confidence: string | null;
      agentApprovals: number | null;
      agentTotal: number | null;
      launchDate: Date | null;
      createdAt: Date;
    }>
  >(Prisma.sql`
    SELECT DISTINCT ON ("modelId")
      "modelId", "provider", "displayName",
      "costPerMinute", "inputType", "resolution", "maxDuration", "qualityMode",
      "source", "status", "confidence",
      "agentApprovals", "agentTotal",
      "launchDate", "createdAt"
    FROM "VideoPricingSnapshot"
    ${where}
    ORDER BY "modelId", "createdAt" DESC
  `);

  return snapshots.filter(currentVideo).map((s) => {
    const score = computeConfidenceScore({
      source: s.source,
      createdAt: s.createdAt,
      agentApprovals: s.agentApprovals,
      agentTotal: s.agentTotal,
      priceUnchanged: true,
    });
    const level = confidenceLevelFromScore(score);
    const freshness = computeFreshness(s.createdAt);
    return {
      modelId: s.modelId,
      provider: s.provider,
      displayName: s.displayName,
      costPerMinute: s.costPerMinute,
      inputType: (s.inputType ?? staticInputTypes.get(s.modelId) ?? null) as VideoModelPricing['inputType'],
      resolution: s.resolution,
      maxDuration: s.maxDuration,
      qualityMode: s.qualityMode,
      source: s.source as VideoModelPricing['source'],
      status: retiredModels.has(s.modelId) ? 'deprecated' as const : (s.status as VideoModelPricing['status']) ?? null,
      confidence: level,
      confidenceScore: score,
      confidenceLevel: level,
      freshness,
      lastUpdated: s.createdAt.toISOString(),
      launchDate: s.launchDate?.toISOString().split('T')[0] ?? staticLaunchDates.get(s.modelId) ?? null,
    };
  });
}

export async function getVideoPriceHistory(
  days: number,
  filters?: { modelId?: string; provider?: string }
): Promise<VideoModelHistory[]> {
  const since = new Date();
  since.setDate(since.getDate() - days);

  const where: Record<string, unknown> = { createdAt: { gte: since } };
  if (filters?.modelId) where.modelId = filters.modelId;
  if (filters?.provider) where.provider = filters.provider;

  const snapshots = await prisma.videoPricingSnapshot.findMany({
    where,
    select: {
      modelId: true,
      provider: true,
      displayName: true,
      costPerMinute: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  const grouped = new Map<
    string,
    { provider: string; displayName: string; history: VideoPriceHistoryPoint[] }
  >();

  for (const s of snapshots) {
    const dateKey = s.createdAt.toISOString().split('T')[0]!;
    if (!grouped.has(s.modelId)) {
      grouped.set(s.modelId, {
        provider: s.provider,
        displayName: s.displayName,
        history: [],
      });
    }

    const group = grouped.get(s.modelId)!;
    const existing = group.history.find((h) => h.date === dateKey);
    if (!existing) {
      group.history.push({
        date: dateKey,
        costPerMinute: s.costPerMinute,
      });
    }
  }

  return Array.from(grouped.entries()).map(([modelId, data]) => ({
    modelId,
    provider: data.provider,
    displayName: data.displayName,
    history: data.history,
  }));
}

export async function seedVideoFromStatic(staticPricing: VideoModelPricing[]): Promise<number> {
  const existingIds = (
    await prisma.videoPricingSnapshot.findMany({
      select: { modelId: true },
      distinct: ['modelId'],
    })
  ).map((r: { modelId: string }) => r.modelId);

  const current = staticPricing.filter((m) => currentVideo(m) && m.status !== 'deprecated' && !retiredModels.has(m.modelId));
  const missing = current.filter((m) => !existingIds.includes(m.modelId));
  let created = 0;

  if (missing.length > 0) {
    const data = missing.map((m) => ({
      modelId: m.modelId,
      provider: m.provider,
      displayName: m.displayName,
      costPerMinute: m.costPerMinute,
      inputType: m.inputType,
      resolution: m.resolution,
      maxDuration: m.maxDuration,
      qualityMode: m.qualityMode,
      source: 'seed',
      status: m.status ?? 'active',
      confidence: m.confidence ?? 'high',
      launchDate: m.launchDate ? new Date(m.launchDate) : null,
    }));

    const result = await prisma.videoPricingSnapshot.createMany({ data });
    created = result.count;
    console.log(`Seeded ${created} new video models (${existingIds.length} already existed)`);
  }

  const withDates = current.filter((m) => m.launchDate);
  let updated = 0;
  for (const m of withDates) {
    const { count } = await prisma.videoPricingSnapshot.updateMany({
      where: { modelId: m.modelId, launchDate: null },
      data: { launchDate: new Date(m.launchDate!) },
    });
    updated += count;
  }
  if (updated > 0) {
    console.log(`Backfilled launchDate on ${updated} existing video records`);
  }

  return created;
}

export async function carryForwardMissingVideo(): Promise<number> {
  const today = new Date().toISOString().split('T')[0]!;
  const startOfDay = new Date(today + 'T00:00:00Z');

  const allModels = await prisma.videoPricingSnapshot.findMany({
    distinct: ['modelId'],
    select: { modelId: true },
  });

  const todayModels = await prisma.videoPricingSnapshot.findMany({
    where: { createdAt: { gte: startOfDay } },
    distinct: ['modelId'],
    select: { modelId: true },
  });
  const todayIds = new Set(todayModels.map((m) => m.modelId));

  const missing = allModels.filter(currentVideo).map((m) => m.modelId)
    .filter((id) => !todayIds.has(id) && !retiredModels.has(id));
  if (missing.length === 0) return 0;

  const data: Array<{
    modelId: string;
    provider: string;
    displayName: string;
    costPerMinute: number;
    inputType: string | null;
    resolution: string | null;
    maxDuration: number | null;
    qualityMode: string | null;
    source: string;
    status: string | null;
    confidence: string;
    launchDate: Date | null;
  }> = [];

  for (const modelId of missing) {
    const original = await findOriginalSnapshot(
      prisma.videoPricingSnapshot.findFirst.bind(prisma.videoPricingSnapshot),
      modelId,
    );
    if (!original) continue;

    const latest = await prisma.videoPricingSnapshot.findFirst({
      where: { modelId },
      orderBy: { createdAt: 'desc' },
    });
    if (!latest) continue;

    data.push({
      modelId: latest.modelId,
      provider: latest.provider,
      displayName: latest.displayName,
      costPerMinute: latest.costPerMinute,
      inputType: latest.inputType,
      resolution: latest.resolution,
      maxDuration: latest.maxDuration,
      qualityMode: latest.qualityMode,
      source: carrySource(latest.source, latest.createdAt, original.source, original.createdAt),
      status: latest.status,
      confidence: latest.confidence,
      launchDate: latest.launchDate,
    });
  }

  if (data.length === 0) return 0;
  const result = await prisma.videoPricingSnapshot.createMany({ data });
  return result.count;
}

export async function registryValidateCarriedVideo(): Promise<RegistryValidationResult> {
  const startOfDay = new Date(new Date().toISOString().split('T')[0] + 'T00:00:00Z');

  const carriedSnapshots = pendingCarries(await prisma.videoPricingSnapshot.findMany({
    where: { createdAt: { gte: startOfDay, lt: new Date(startOfDay.getTime() + 86_400_000) } },
    select: { id: true, provider: true, modelId: true, source: true, createdAt: true, costPerMinute: true },
  })).filter(currentVideo);

  if (carriedSnapshots.length === 0) return { validated: 0, unvalidated: 0 };

  const registryByModel = new Map(
    STATIC_VIDEO_PRICING.map((m) => [m.modelId, m])
  );

  const matchIds: string[] = [];
  const mismatchIds: string[] = [];

  for (const snap of carriedSnapshots) {
    const reg = registryByModel.get(snap.modelId);
    if (reg && reg.costPerMinute === snap.costPerMinute) {
      matchIds.push(snap.id);
    } else {
      mismatchIds.push(snap.id);
    }
  }

  if (matchIds.length > 0) {
    await prisma.videoPricingSnapshot.updateMany({
      where: { id: { in: matchIds } },
      data: { source: 'admin', confidence: 'high' },
    });
  }

  if (mismatchIds.length > 0) {
    await prisma.videoPricingSnapshot.updateMany({
      where: { id: { in: mismatchIds } },
      data: { confidence: 'low' },
    });
  }

  return { validated: matchIds.length, unvalidated: mismatchIds.length };
}

export async function getKnownVideoModelIds(): Promise<Set<string>> {
  const { STATIC_VIDEO_PRICING } = await import('pricetoken');
  const staticIds = STATIC_VIDEO_PRICING.map((m) => m.modelId);
  const dbIds = (
    await prisma.videoPricingSnapshot.findMany({
      distinct: ['modelId'],
      select: { modelId: true },
    })
  ).map((r: { modelId: string }) => r.modelId);
  return new Set([...staticIds, ...dbIds].filter(modelId => currentVideo({ modelId })));
}
