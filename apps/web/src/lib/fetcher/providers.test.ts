import { describe, it, expect } from 'vitest';
import { PRICING_PROVIDERS, VIDEO_PROVIDERS } from './providers';
import { AVATAR_PROVIDERS, distinctHeyGenModels } from './avatar-providers';
import { IMAGE_PRICING_PROVIDERS } from './image-providers';
import { STT_PROVIDERS } from './stt-providers';
import { TTS_PROVIDERS } from './tts-providers';
import { MUSIC_PROVIDERS } from './music-providers';

it('prevents conflicting HeyGen Speed tiers from sharing a verification vote', () => {
  const audio = {
    modelId: 'heygen-translation-speed-audio-only', displayName: 'Speed', costPerMinute: 0.57, lipSync: false,
  };
  const synced = { ...audio, lipSync: true, costPerMinute: 0.81 };
  const separate = { ...synced, modelId: 'heygen-translation-speed-lip-sync' };
  expect(distinctHeyGenModels([audio, { ...audio }, separate])).toEqual([audio, separate]);
  expect(distinctHeyGenModels([{ ...audio, modelId: 'heygen-translation-speed' }])).toEqual([]);
  expect(() => distinctHeyGenModels([{ ...separate, lipSync: false }])).toThrow(/lip sync/);
  for (const conflict of [synced, { ...audio, lipSync: true }, { ...audio, costPerMinute: 0.81 }]) {
    expect(() => distinctHeyGenModels([audio, conflict])).toThrow(/heygen-translation-speed/);
    expect(() => distinctHeyGenModels([conflict, audio])).toThrow(/heygen-translation-speed/);
  }
});

it('reads rendered Replicate video rates for both Seedance tiers and Wan resolutions', () => {
  const source = VIDEO_PROVIDERS.replicate!;
  expect(source.requiresBrowser).toBe(true);
  expect(source.browserOptions?.waitForUsdPrice).toBe(true);
  expect([source.url, ...(source.fallbackUrls ?? [])]).toEqual([
    'https://replicate.com/bytedance/seedance-1-pro-fast',
    'https://replicate.com/bytedance/seedance-1-lite',
    'https://replicate.com/wavespeedai/wan-2.1-i2v-480p',
    'https://replicate.com/wavespeedai/wan-2.1-i2v-720p',
  ]);
});

it('reads ElevenLabs music rates directly from API pricing', () => {
  expect(MUSIC_PROVIDERS.elevenlabs).toMatchObject({
    url: 'https://elevenlabs.io/pricing/api',
    requiresBrowser: false,
  });
});

it('uses the Kling API balance tables without consumer pricing sources', () => {
  const source = VIDEO_PROVIDERS.kling!;
  expect(source.url).toBe('https://kling.ai/document-api/pricing/base/video');
  expect(source.browserOptions?.klingBalance).toBe(true);
  expect(source.fallbackUrls).toBeUndefined();
});

it('reads speech API rates directly without mixing in subscription plans', () => {
  expect(TTS_PROVIDERS.openai).toMatchObject({
    url: 'https://developers.openai.com/api/docs/models/tts-1',
    requiresBrowser: false,
  });
  for (const catalog of [STT_PROVIDERS, TTS_PROVIDERS]) {
    expect(catalog.deepgram!.url).toBe('https://deepgram.com/pricing');
    expect(catalog.elevenlabs!.url).toBe('https://elevenlabs.io/pricing/api');
  }
  expect(STT_PROVIDERS.assemblyai!.url).toBe('https://www.assemblyai.com/pricing');
  for (const source of [
    STT_PROVIDERS.assemblyai!, STT_PROVIDERS.deepgram!, STT_PROVIDERS.elevenlabs!,
    TTS_PROVIDERS.deepgram!, TTS_PROVIDERS.elevenlabs!,
  ]) {
    expect(source.requiresBrowser).toBe(false);
    expect(source.fallbackUrls).toBeUndefined();
  }
});

it('reads separate rendered BytePlus rates for images and video', () => {
  const image = IMAGE_PRICING_PROVIDERS.bytedance!;
  const video = VIDEO_PROVIDERS.seedance!;
  expect(image.url).toContain('docs.byteplus.com/en/docs/ModelArk/model-pricing');
  expect(video.url).toBe(image.url);
  expect(image.browserOptions?.modelArkSection).toBe('image');
  expect(video.browserOptions?.modelArkSection).toBe('video');
  for (const source of [image, video]) {
    expect(source.requiresBrowser).toBe(true);
    expect(source.browserOptions?.waitForUsdPrice).toBe(true);
  }
});

describe('avatar pricing sources', () => {
  it('uses public rate pages for HeyGen and FAL without launching Chromium', () => {
    expect(AVATAR_PROVIDERS.heygen!.url).toContain('help.heygen.com/en/articles/10060327-');
    expect(AVATAR_PROVIDERS.fal!.url).toBe('https://fal.ai/models/veed/fabric-1.0');
    for (const provider of ['heygen', 'fal']) {
      expect(AVATAR_PROVIDERS[provider]!.requiresBrowser).toBeFalsy();
    }
  });

  it('uses the rendered Fabric price instead of a Replicate collection listing', () => {
    const source = AVATAR_PROVIDERS.replicate!;
    expect(source.url).toBe('https://replicate.com/veed/fabric-1.0');
    expect(source.requiresBrowser).toBe(true);
    expect(source.browserOptions?.waitForUsdPrice).toBe(true);
    expect(source.fallbackUrls).not.toContain(source.url);
  });
});

describe('PRICING_PROVIDERS', () => {
  it('polls current text providers without the retired Qwen listings', () => {
    expect(Object.keys(PRICING_PROVIDERS)).toEqual(
      expect.arrayContaining(['openai', 'anthropic', 'google', 'deepseek', 'xai', 'cohere', 'ai21'])
    );
    expect(PRICING_PROVIDERS.qwen).toBeUndefined();
  });

  it('all URLs are valid HTTPS URLs', () => {
    for (const config of Object.values(PRICING_PROVIDERS)) {
      expect(config.url).toMatch(/^https:\/\//);
    }
  });

  it('all providers have display names', () => {
    for (const config of Object.values(PRICING_PROVIDERS)) {
      expect(config.displayName.length).toBeGreaterThan(0);
    }
  });

  it('uses the correct OpenAI developers URL', () => {
    expect(PRICING_PROVIDERS.openai!.url).toBe(
      'https://developers.openai.com/api/docs/pricing'
    );
  });

  it('uses the correct Anthropic platform URL', () => {
    expect(PRICING_PROVIDERS.anthropic!.url).toBe(
      'https://platform.claude.com/docs/en/docs/about-claude/models'
    );
  });

  it('uses the correct Google AI dev URL', () => {
    expect(PRICING_PROVIDERS.google!.url).toBe(
      'https://ai.google.dev/gemini-api/docs/pricing'
    );
  });

  it('uses the correct DeepSeek API docs URL', () => {
    expect(PRICING_PROVIDERS.deepseek!.url).toBe(
      'https://api-docs.deepseek.com/quick_start/pricing'
    );
  });

  it('fallback URLs are valid HTTPS URLs when present', () => {
    for (const config of Object.values(PRICING_PROVIDERS)) {
      if (config.fallbackUrls) {
        for (const url of config.fallbackUrls) {
          expect(url).toMatch(/^https:\/\//);
        }
      }
    }
  });

  it('openai, anthropic, and google have fallback URLs', () => {
    expect(PRICING_PROVIDERS.openai!.fallbackUrls?.length).toBeGreaterThan(0);
    expect(PRICING_PROVIDERS.anthropic!.fallbackUrls?.length).toBeGreaterThan(0);
    expect(PRICING_PROVIDERS.google!.fallbackUrls?.length).toBeGreaterThan(0);
  });

  it('deepseek and xai have no fallback URLs', () => {
    expect(PRICING_PROVIDERS.deepseek!.fallbackUrls).toBeUndefined();
    expect(PRICING_PROVIDERS.xai!.fallbackUrls).toBeUndefined();
  });

  it('uses the correct xAI docs URL', () => {
    expect(PRICING_PROVIDERS.xai!.url).toBe('https://docs.grok.com/developers/models.md');
  });

  it('reads xAI text prices without Chromium', () => {
    expect(PRICING_PROVIDERS.xai!.requiresBrowser).toBeUndefined();
  });
});

describe('VIDEO_PROVIDERS', () => {
  it('only fetches current video providers', () => {
    expect(Object.keys(VIDEO_PROVIDERS)).toEqual(
      expect.arrayContaining(['runway', 'pika', 'kling', 'minimax', 'seedance', 'fal', 'ltx', 'xai', 'replicate'])
    );
    expect(VIDEO_PROVIDERS.veo).toBeUndefined();
    expect(VIDEO_PROVIDERS.sora).toBeUndefined();
  });

  it('all URLs are valid HTTPS URLs', () => {
    for (const config of Object.values(VIDEO_PROVIDERS)) {
      expect(config.url).toMatch(/^https:\/\//);
    }
  });

  it('all providers have display names', () => {
    for (const config of Object.values(VIDEO_PROVIDERS)) {
      expect(config.displayName.length).toBeGreaterThan(0);
    }
  });

  it('most video providers require browser scraping', () => {
    const browserProviders = ['runway', 'kling', 'minimax', 'seedance', 'fal', 'replicate'];
    for (const id of browserProviders) {
      expect(VIDEO_PROVIDERS[id]!.requiresBrowser).toBe(true);
    }
  });

  it('excludes historical Luma from live scraping', () => {
    expect(VIDEO_PROVIDERS.luma).toBeUndefined();
  });

  it('uses the pay-go pricing URL for MiniMax', () => {
    expect(VIDEO_PROVIDERS.minimax!.url).toBe('https://platform.minimax.io/docs/guides/pricing-paygo');
    expect(VIDEO_PROVIDERS.minimax!.browserOptions?.waitForUsdPrice).toBe(true);
  });
});
