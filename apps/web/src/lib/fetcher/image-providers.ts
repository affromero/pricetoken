import { MODELARK_PRICING, type BrowserFetchOptions } from './providers';

export interface ImageProviderConfig {
  url: string;
  displayName: string;
  fallbackUrls?: string[];
  requiresBrowser?: boolean;
  browserOptions?: BrowserFetchOptions;
}

export const IMAGE_PRICING_PROVIDERS: Record<string, ImageProviderConfig> = {
  google: {
    url: 'https://cloud.google.com/model-garden/pricing#imagen',
    displayName: 'Google Cloud Imagen',
  },
  stability: {
    url: 'https://platform.stability.ai/pricing',
    displayName: 'Stability AI',
    requiresBrowser: true,
  },
  bfl: {
    url: 'https://docs.bfl.ml/quick_start/pricing',
    displayName: 'Black Forest Labs',
  },
  recraft: {
    url: 'https://www.recraft.ai/docs/api-reference/pricing',
    displayName: 'Recraft',
  },
  bytedance: {
    url: MODELARK_PRICING,
    displayName: 'Bytedance',
    requiresBrowser: true,
    browserOptions: { waitForUsdPrice: true, modelArkSection: 'image' },
  },
  fal: {
    url: 'https://fal.ai/models?category=image-generation',
    displayName: 'fal.ai',
    requiresBrowser: true,
    fallbackUrls: [
      'https://fal.ai/models/fal-ai/flux-pro',
      'https://fal.ai/models/fal-ai/flux-schnell',
      'https://fal.ai/models/fal-ai/flux-dev',
      'https://fal.ai/models/fal-ai/flux-2-pro',
      'https://fal.ai/models/fal-ai/flux-2-flex',
      'https://fal.ai/models/fal-ai/recraft-v3',
      'https://fal.ai/models/fal-ai/ideogram/v2',
      'https://fal.ai/models/fal-ai/ideogram/v3',
      'https://fal.ai/models/fal-ai/stable-diffusion-v3-medium',
      'https://fal.ai/models/fal-ai/flux-kontext/pro',
    ],
    browserOptions: { waitMs: 8000, scrollToBottom: true },
  },
  ideogram: {
    url: 'https://docs.ideogram.ai/plans-and-pricing/available-plans',
    displayName: 'Ideogram',
    fallbackUrls: ['https://docs.ideogram.ai/api-reference/generate'],
  },
  xai: {
    url: 'https://docs.grok.com/developers/models.md#image',
    displayName: 'xAI',
  },
};

export function grokImageRows(page: string): Map<string, number> {
  const table = page.split('### Image & Video Pricing')[1]?.trim().split(/\r?\n\s*\r?\n/)[0] ?? '';
  const prices = new Map<string, number>();
  for (const line of table.split(/\r?\n/)) {
    const row = /^\| (grok-imagine-image(?:-2\.0)?) \| \$(\d+\.\d+) \/ image \|$/.exec(line);
    if (!row) continue;
    const id = row[1]!;
    const price = Number(row[2]);
    if (prices.has(id) || !Number.isFinite(price) || price <= 0) throw new Error('Invalid Grok image price');
    prices.set(id, price);
  }
  if (prices.size !== 2) throw new Error('Incomplete Grok image pricing');
  return prices;
}
