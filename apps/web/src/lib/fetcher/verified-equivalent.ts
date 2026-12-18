interface MinutePrice {
  provider: string;
  modelId: string;
  costPerMinute: number;
  createdAt: Date;
  agentTotal: number | null;
  source: string;
  sttType?: string | null;
  resolution?: string | null;
  avatarType?: string | null;
  lipSync?: boolean | null;
  qualityMode?: string | null;
}

// Only these historical spellings have a reviewed one-to-one equivalent.
function counterpart(row: MinutePrice): string | undefined {
  if (row.provider === 'assemblyai') {
    if (row.modelId === 'assemblyai-stt-3-7' && row.sttType === 'batch') {
      return 'assemblyai-stt-3.7';
    }
    if (row.sttType !== 'streaming' && row.sttType !== 'real-time') return;
    if (row.modelId === 'assemblyai-stt-3-7-realtime') return 'assemblyai-stt-3.7-realtime';
    if (row.modelId === 'assemblyai-stt-3-7-realtime-agent') return 'assemblyai-stt-3.7-realtime-agent';
  }
  if (row.provider !== 'fal' || row.avatarType !== 'standard' || !row.lipSync) return;
  const tier = row.resolution;
  if (tier !== '480p' && tier !== '720p') return;
  if (row.qualityMode && row.qualityMode !== (tier === '480p' ? 'standard' : 'premium')) return;
  if (row.modelId === `fal-veed-fabric-${tier}`) return `fal-veed-fabric-1.0-${tier}`;
}

export function hasVerifiedEquivalent(carry: MinutePrice, rows: readonly MinutePrice[]): boolean {
  const id = counterpart(carry);
  if (!id || carry.source !== 'carried') return false;
  const day = carry.createdAt.toISOString().slice(0, 10);
  const matches = rows.filter(row => row.provider === carry.provider && row.modelId === id &&
    row.createdAt.toISOString().startsWith(day));
  const latest = Math.max(...matches.map(row => row.createdAt.getTime()));
  const newest = matches.filter(row => row.createdAt.getTime() === latest);
  const verified = newest[0];
  if (!verified || newest.length !== 1 || verified.source !== 'verified' ||
      !verified.agentTotal || verified.agentTotal < 1 ||
      verified.costPerMinute !== carry.costPerMinute) return false;
  return counterpart({ ...verified, modelId: carry.modelId }) === id;
}
