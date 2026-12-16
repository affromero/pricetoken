import { describe, it, expect } from 'vitest';
import { PRICING_PROVIDERS, VIDEO_PROVIDERS } from './providers';
import { AVATAR_PROVIDERS } from './avatar-providers';
import { IMAGE_PRICING_PROVIDERS } from './image-providers';
import { STT_PROVIDERS } from './stt-providers';
import { TTS_PROVIDERS } from './tts-providers';
import { MUSIC_PROVIDERS } from './music-providers';

it('reads ElevenLabs music rates directly from API pricing', () => {
  expect(MUSIC_PROVIDERS.elevenlabs).toMatchObject({
    url: 'https://elevenlabs.io/pricing/api',
    requiresBrowser: false,
  });
});

it('uses the Kling API balance tables without consumer pricing sources', () => {
  const source = VIDEO_PROVIDERS.kling!;
  expect(source.url).toBe('https://kling.ai/dev/pricing');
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
  it('exports configs for all 8 providers', () => {
    expect(Object.keys(PRICING_PROVIDERS)).toEqual(
      expect.arrayContaining(['openai', 'anthropic', 'google', 'deepseek', 'xai', 'qwen', 'cohere', 'ai21'])
    );
    expect(Object.keys(PRICING_PROVIDERS)).toHaveLength(8);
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
  it('exports configs for all 12 video providers', () => {
    expect(Object.keys(VIDEO_PROVIDERS)).toEqual(
      expect.arrayContaining(['runway', 'sora', 'veo', 'pika', 'kling', 'luma', 'minimax', 'seedance', 'fal', 'ltx', 'xai', 'replicate'])
    );
    expect(Object.keys(VIDEO_PROVIDERS)).toHaveLength(12);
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
    const browserProviders = ['runway', 'pika', 'kling', 'minimax', 'seedance', 'fal', 'replicate'];
    for (const id of browserProviders) {
      expect(VIDEO_PROVIDERS[id]!.requiresBrowser).toBe(true);
    }
  });

  it('sora, veo, luma do not require browser scraping', () => {
    expect(VIDEO_PROVIDERS.sora!.requiresBrowser).toBeUndefined();
    expect(VIDEO_PROVIDERS.veo!.requiresBrowser).toBeUndefined();
    expect(VIDEO_PROVIDERS.luma!.requiresBrowser).toBeUndefined();
  });

  it('uses the pay-go pricing URL for MiniMax', () => {
    expect(VIDEO_PROVIDERS.minimax!.url).toBe('https://platform.minimax.io/docs/guides/pricing-paygo');
    expect(VIDEO_PROVIDERS.minimax!.browserOptions?.waitForUsdPrice).toBe(true);
  });
});
