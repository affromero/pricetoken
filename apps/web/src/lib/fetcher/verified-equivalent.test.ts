import { expect, it } from 'vitest';
import { hasVerifiedEquivalent } from './verified-equivalent';
import { STT_SYSTEM_PROMPT } from './stt-system-prompt';
import { AVATAR_SYSTEM_PROMPT } from './avatar-system-prompt';

const carry = {
  provider: 'assemblyai', modelId: 'assemblyai-stt-3-7', sttType: 'batch',
  source: 'carried', costPerMinute: 0.0035, agentTotal: null, createdAt: new Date(100),
};
const verified = {
  ...carry, modelId: 'assemblyai-stt-3.7', source: 'verified', agentTotal: 3, createdAt: new Date(50),
};

it.each(['', '-realtime', '-realtime-agent'])('matches only AssemblyAI 3.7%s', suffix => {
  const legacy = { ...carry, modelId: carry.modelId + suffix, sttType: suffix ? 'streaming' : 'batch' };
  const fresh = { ...verified, modelId: verified.modelId + suffix, sttType: suffix ? 'real-time' : 'batch' };
  expect(STT_SYSTEM_PROMPT).toContain(fresh.modelId);
  expect(hasVerifiedEquivalent(legacy, [fresh])).toBe(true);
  expect(hasVerifiedEquivalent(legacy, [{ ...fresh, modelId: fresh.modelId + '-agent' }])).toBe(false);
  expect(hasVerifiedEquivalent(legacy, [{ ...fresh, sttType: null }])).toBe(false);
});

it.each(['480p', '720p'])('requires the same fal Fabric 1.0 resolution at %s', resolution => {
  const legacy = {
    ...carry, provider: 'fal', modelId: `fal-veed-fabric-${resolution}`, resolution,
    avatarType: 'standard', lipSync: true, qualityMode: resolution === '480p' ? 'standard' : 'premium',
  };
  const fresh = {
    ...legacy, ...verified, provider: 'fal', modelId: `fal-veed-fabric-1.0-${resolution}`, qualityMode: null,
  };
  expect(AVATAR_SYSTEM_PROMPT).toContain(fresh.modelId);
  expect(AVATAR_SYSTEM_PROMPT).not.toContain('"Fabric 1.0" → "replicate');
  expect(hasVerifiedEquivalent(legacy, [fresh])).toBe(true);
  for (const change of [{ resolution: '1080p' }, { provider: 'replicate' }, { lipSync: false },
    { qualityMode: 'ultra' }, { modelId: `fal-veed-fabric-2.0-${resolution}` }]) {
    expect(hasVerifiedEquivalent(legacy, [{ ...fresh, ...change }])).toBe(false);
  }
});

it('keeps ambiguous, stale, conflicting and unreviewed entries pending', () => {
  for (const change of [{ agentTotal: null }, { source: 'admin' }, { costPerMinute: 1 },
    { createdAt: new Date(86400000) }, { provider: 'other' }]) {
    expect(hasVerifiedEquivalent(carry, [{ ...verified, ...change }])).toBe(false);
  }
  expect(hasVerifiedEquivalent(carry, [verified, verified])).toBe(false);
  const conflict = { ...verified, source: 'flagged', createdAt: new Date(101) };
  expect(hasVerifiedEquivalent(carry, [conflict, verified])).toBe(false);
  expect(hasVerifiedEquivalent(carry, [verified, conflict])).toBe(false);
});
