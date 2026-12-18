import type { ProviderConfig } from './providers';
import type { ExtractedAvatarModel } from './avatar-extractor';
import { isDeepStrictEqual } from 'node:util';

export function hasStandaloneRate(model: { modelId: string }): boolean {
  return model.modelId !== 'heygen-translation-proofread' &&
    model.modelId !== 'heygen-translation-speed';
}

// Verification votes are keyed by model ID. Two different rows cannot share a vote.
export function distinctHeyGenModels(models: ExtractedAvatarModel[]): ExtractedAvatarModel[] {
  const unique = new Map<string, ExtractedAvatarModel>();
  for (const model of models) {
    if (!hasStandaloneRate(model)) continue;
    if ((model.modelId === 'heygen-translation-speed-audio-only' && model.lipSync !== false) ||
        (model.modelId === 'heygen-translation-speed-lip-sync' && model.lipSync !== true)) {
      throw new Error(`Invalid lip sync for ${model.modelId}`);
    }
    const prior = unique.get(model.modelId);
    if (prior && !isDeepStrictEqual(prior, model)) {
      throw new Error(`Conflicting HeyGen prices or metadata for ${model.modelId}`);
    }
    unique.set(model.modelId, model);
  }
  return [...unique.values()];
}

export const AVATAR_PROVIDERS: Record<string, ProviderConfig> = {
  heygen: {
    url: 'https://help.heygen.com/en/articles/10060327-heygen-api-pricing-credits-explained',
    displayName: 'HeyGen',
  },
  fal: {
    url: 'https://fal.ai/models/veed/fabric-1.0',
    displayName: 'FAL',
    fallbackUrls: [
      'https://fal.ai/models/fal-ai/heygen/avatar4/image-to-video',
      'https://fal.ai/models/fal-ai/heygen/avatar4/digital-twin',
      'https://fal.ai/models?category=avatar',
    ],
  },
  runway: {
    url: 'https://docs.dev.runwayml.com/guides/pricing/',
    displayName: 'Runway',
    requiresBrowser: true,
    fallbackUrls: ['https://docs.dev.runwayml.com/guides/models/'],
    browserOptions: { waitMs: 5000, scrollToBottom: true },
  },
  replicate: {
    url: 'https://replicate.com/veed/fabric-1.0',
    displayName: 'Replicate',
    requiresBrowser: true,
    fallbackUrls: [
      'https://replicate.com/cjwbw/sadtalker',
      'https://replicate.com/devxpy/cog-wav2lip',
      'https://replicate.com/chenxwh/video-retalking',
      'https://replicate.com/bytedance/dreamactor-m2.0',
    ],
    browserOptions: { waitForUsdPrice: true, scrollToBottom: true },
  },
};
