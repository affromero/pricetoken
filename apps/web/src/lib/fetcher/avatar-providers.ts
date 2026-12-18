import type { ProviderConfig } from './providers';
import type { ExtractedAvatarModel } from './avatar-extractor';
import { isDeepStrictEqual } from 'node:util';

// Verification votes are keyed by model ID. Two different rows cannot share a vote.
export function distinctHeyGenModels(models: ExtractedAvatarModel[]): ExtractedAvatarModel[] {
  const unique = new Map<string, ExtractedAvatarModel>();
  for (const model of models) {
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
