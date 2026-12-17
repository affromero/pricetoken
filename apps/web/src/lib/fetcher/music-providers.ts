import type { ProviderConfig } from './providers';
import type { ExtractedMusicModel } from './music-extractor';

export function checkMusicSource(provider: string, page: string): string {
  if (provider === 'sunoapi' && /forgot password|sign in.{0,80}sign up/i.test(page)) {
    throw new Error('SunoAPI billing requires sign-in. No generation price verified.');
  }
  if (provider !== 'soundverse') return page;
  const section = page.match(/Music generation operations:\s*generate_music\b.*?USD per track\b/i);
  if (!section) throw new Error('Soundverse music generation table missing');
  return section[0];
}

export function validateSoundverse(page: string, models: ExtractedMusicModel[]): void {
  const rate = page.match(/Version Royalty-Free Standard Distribution Sync Master v5(?: \/ v\d+)* \$(\d+(?:\.\d+)?) /);
  const model = models[0];
  if (!rate || models.length !== 1 || model?.modelId !== 'soundverse-music' ||
      !(Number(rate[1]) > 0) || model.costPerMinute !== Number(rate[1]) / 4) {
    throw new Error('Soundverse estimate differs from the royalty-free v5 track rate');
  }
  model.vocals = false;
  delete model.maxDuration;
  model.pricingNote = `Estimated from $${rate[1]} per royalty-free v5 track assuming 4 minutes`;
}

export const MUSIC_PROVIDERS: Record<string, ProviderConfig> = {
  elevenlabs: {
    url: 'https://elevenlabs.io/pricing/api',
    displayName: 'ElevenLabs',
    requiresBrowser: false,
  },
  soundverse: {
    url: 'https://www.soundverse.ai/docs/tool-catalog',
    displayName: 'Soundverse',
    requiresBrowser: false,
  },
  sunoapi: {
    url: 'https://sunoapi.org/billing',
    displayName: 'SunoAPI.org',
    requiresBrowser: true,
  },
};
